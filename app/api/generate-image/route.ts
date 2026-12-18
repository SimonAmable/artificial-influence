import { generateImage } from 'ai';
import {
  FAL_ACCOUNT_FAILURE_USER_MESSAGE,
  formatFalClientError,
  isFalAccountFailure,
} from '@/lib/server/fal-client-error';
import { recordGenerationFailure } from '@/lib/server/record-generation-failure';
import { replicate } from '@ai-sdk/replicate';
import { xai } from '@ai-sdk/xai';
import Replicate from 'replicate';
import { NextRequest, NextResponse } from 'next/server';
import { enhancePrompt, enhancePromptForJSONModels } from '@/lib/prompt-enhancement';
import { getAuthenticatedRequestContext } from '@/lib/server/request-auth';
import { authContextFailureResponse } from '@/lib/server/require-active-user';
import { checkUserHasCredits, deductUserCredits } from '@/lib/credits';
import {
  buildImagePricingParameters,
  resolveGenerationPricingQuote,
} from '@/lib/generation-pricing';
import {
  aspectRatioToDimensions,
  buildReplicateReferenceImageInput,
  modelUsesDimensions,
  parseReplicateInputDefaults,
} from '@/lib/utils/model-parameters';
import {
  buildReplicateQwenImageEditPlusInput,
  isQwenImageEditPlusLoraModel,
} from '@/lib/server/replicate-qwen-image-edit-plus';
import { DEFAULT_IMAGE_MODEL_IDENTIFIER } from '@/lib/constants/models';
import { runReplicatePollingImageGeneration } from '@/lib/server/replicate-image-generation';
import {
  buildFalImageRequest,
  isSupportedFalImageModel,
  submitFalImageQueue,
} from '@/lib/server/fal-image';
import { upscaleImageUrlTo4mp } from '@/lib/server/upscale-image';
import { getStudioToolCredits, parseStudioToolOutputTier } from '@/lib/image/studio-tools/pricing';
import { buildQwenImage21WaveSpeedRequest } from '@/lib/server/wavespeed-qwen-image-21-request';
import { parseWaveSpeedLorasFormValue } from '@/lib/image/wavespeed-loras';
import { submitWaveSpeedPrediction } from '@/lib/server/wavespeed-video';
import { wavespeedStoredEndpoint } from '@/lib/server/wavespeed-wan30-request';
import {
  buildReplicateGptImage2Input,
  isReplicateGptImage2Model,
} from '@/lib/server/replicate-gpt-image';
import { applyMinimalReplicateImageModeration } from '@/lib/server/minimal-moderation';
import { getAutoStripImageMetadata } from '@/lib/server/auto-strip-image-metadata';
import { hasUnicanMediaTools, isIdentitySwapTool } from '@/lib/product/media-tools';
import { uploadPreparedGeneratedImage } from '@/lib/server/store-generated-image';
import { isContentModerationMessage } from '@/lib/generate-image-client';
import {
  parseReferenceImageUrlsFromForm,
  resolveFormReferenceImageUrl,
} from '@/lib/server/form-reference-image-urls';
import { ANGLES_TOOL, isAnglesModelId } from '@/lib/angles/constants';
import {
  callXaiImageEdits,
  shouldUseDirectXaiImageEdits,
  toXaiGenerateImageResult,
} from '@/lib/server/xai-image-edits';
import { resolveXaiAspectRatio } from '@/lib/server/xai-aspect-ratio';
import {
  parseStudioBoardFieldsFromFormData,
  studioBoardFieldsForIndex,
} from '@/lib/studio/form-data';
import { assertStudioProjectOwned } from '@/lib/studio/database-server';
import {
  generateStudioToolImageWithFallback,
  isModerationGenerationFailure,
  isStudioImageToolTag,
} from '@/lib/server/studio-tool-image-generation';
import { resolveXaiImageQuality } from '@/lib/grok-image-2';

const STALE_PENDING_MINUTES = 30;
const FREE_CONCURRENCY_LIMIT = 1;
const PAID_CONCURRENCY_LIMIT = 3;

export async function POST(request: NextRequest) {
  const requestStartTime = Date.now();
  const failureContext: { userId: string | null; model: string | null } = { userId: null, model: null };
  console.log('[generate-image] ===== Request started =====');
  
  try {
    // Provider-specific API keys are validated after the model is selected (Replicate, Fal, xAI).

    // Get authenticated user
    console.log('[generate-image] Authenticating user...');
    const { supabase, user, error: authError } = await getAuthenticatedRequestContext(
      request,
      ['generations:write'],
    );
    
    if (authError || !user) {
      console.error('[generate-image] Authentication failed:', authError?.message || 'No user');
      return authContextFailureResponse(authError);
    }
    console.log('[generate-image] ✓ User authenticated:', { userId: user.id, email: user.email });
    failureContext.userId = user.id;

    // Clean stale pending requests so users are not blocked forever by abandoned runs.
    const staleCutoff = new Date(Date.now() - STALE_PENDING_MINUTES * 60 * 1000).toISOString();
    const { error: staleCleanupError } = await supabase
      .from('generations')
      .update({
        status: 'failed',
        error_message: 'Timed out/stale pending cleanup',
      })
      .eq('user_id', user.id)
      .eq('type', 'image')
      .eq('status', 'pending')
      .lt('created_at', staleCutoff);

    if (staleCleanupError) {
      console.error('[generate-image] Failed to clean stale pending generations:', staleCleanupError);
      return NextResponse.json(
        { error: 'Failed to validate active generations', message: staleCleanupError.message },
        { status: 500 }
      );
    }

    const { count: activeGenerationsCount, error: pendingCountError } = await supabase
      .from('generations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('type', 'image')
      .eq('status', 'pending')
      .gte('created_at', staleCutoff);

    if (pendingCountError) {
      console.error('[generate-image] Failed to count pending generations:', pendingCountError);
      return NextResponse.json(
        { error: 'Failed to validate active generations', message: pendingCountError.message },
        { status: 500 }
      );
    }

    const { data: activeSubscription, error: subscriptionError } = await supabase
      .from('subscriptions')
      .select('id, status')
      .eq('user_id', user.id)
      .in('status', ['active', 'trialing'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (subscriptionError) {
      console.error('[generate-image] Failed to read active subscription, falling back to profiles.is_pro:', subscriptionError);
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('is_pro')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) {
      console.error('[generate-image] Failed to read profiles.is_pro, defaulting to free tier:', profileError);
    }

    const isPaidTier = Boolean(activeSubscription) || Boolean(profile?.is_pro);
    const tier = isPaidTier ? 'paid' : 'free';
    const limit = isPaidTier ? PAID_CONCURRENCY_LIMIT : FREE_CONCURRENCY_LIMIT;
    const activeGenerations = activeGenerationsCount ?? 0;

    if (activeGenerations >= limit) {
      return NextResponse.json(
        {
          error: 'Concurrency limit reached',
          message: `You have ${activeGenerations} active image generation request${activeGenerations === 1 ? '' : 's'} (limit: ${limit} for ${tier} tier).`,
          activeGenerations,
          limit,
          tier,
        },
        {
          status: 429,
          headers: {
            'Retry-After': '30',
          },
        }
      );
    }

    // Parse FormData
    console.log('[generate-image] Parsing FormData...');
    const formData = await request.formData();
    const prompt = formData.get('prompt') as string;
    const referenceImageFiles = formData.getAll('referenceImages') as File[];
    const referenceImageUrlInputs = parseReferenceImageUrlsFromForm(formData);
    const enhancePromptValue = formData.get('enhancePrompt');
    const shouldEnhance = enhancePromptValue === 'true';
    const modelIdentifier = (formData.get('model') as string) || DEFAULT_IMAGE_MODEL_IDENTIFIER;
    failureContext.model = modelIdentifier;
    
    // Get optional parameters from form data
    const aspectRatio = formData.get('aspectRatio') as string | null;
    const size = formData.get('size') as string | null;
    const n = formData.get('n') ? parseInt(formData.get('n') as string) : null;
    const seed = formData.get('seed') ? parseInt(formData.get('seed') as string) : null;
    let aspect_ratio = formData.get('aspect_ratio') as string | null;
    const resolution = formData.get('resolution') as string | null;
    const output_format = formData.get('output_format') as string | null;
    const quality = (formData.get('quality') as string | null)?.toLowerCase() ?? null;
    const outputQualityRaw = formData.get('output_quality') as string | null;
    const output_quality =
      outputQualityRaw != null && outputQualityRaw !== ''
        ? Number(outputQualityRaw)
        : null;
    const moderation = (formData.get('moderation') as string | null)?.toLowerCase() ?? null;
    const background = (formData.get('background') as string | null)?.toLowerCase() ?? null;
    const widthForm = formData.get('width');
    const heightForm = formData.get('height');
    const width = widthForm ? parseInt(widthForm as string) : null;
    const height = heightForm ? parseInt(heightForm as string) : null;
    const tool = formData.get('tool') as string | null;
    if (!hasUnicanMediaTools && (isIdentitySwapTool(tool) || isIdentitySwapTool(modelIdentifier))) {
      return NextResponse.json({ error: 'Face Swap and Character Swap are unavailable in Presence Studio.' }, { status: 404 });
    }
    const requestedCharacterAssetId = formData.get('characterAssetId') as string | null;
    const sourceGenerationId = formData.get('sourceGenerationId') as string | null;
    const studioBoardFields = parseStudioBoardFieldsFromFormData(formData);
    if (studioBoardFields) {
      const ownsProject = await assertStudioProjectOwned(
        supabase,
        user.id,
        studioBoardFields.studio_project_id,
      );
      if (!ownsProject) {
        return NextResponse.json({ error: 'Studio project not found' }, { status: 400 });
      }
    }
    let characterAssetId: string | null = null;
    if (requestedCharacterAssetId) {
      const { data: character } = await supabase
        .from('assets')
        .select('id')
        .eq('id', requestedCharacterAssetId)
        .eq('user_id', user.id)
        .eq('category', 'character')
        .maybeSingle();
      if (!character) {
        return NextResponse.json({ error: 'Character asset not found' }, { status: 400 });
      }
      characterAssetId = character.id;
    } else if (sourceGenerationId) {
      const { data: sourceGeneration } = await supabase
        .from('generations')
        .select('character_asset_id')
        .eq('id', sourceGenerationId)
        .eq('user_id', user.id)
        .maybeSingle();
      characterAssetId = sourceGeneration?.character_asset_id ?? null;
    }
    const goFastValue = formData.get('go_fast');
    const go_fast =
      goFastValue === 'true' ? true : goFastValue === 'false' ? false : null;
    const loraScaleRaw = formData.get('lora_scale') as string | null;
    const lora_scale =
      loraScaleRaw != null && loraScaleRaw !== '' ? Number(loraScaleRaw) : null;

    if (tool === ANGLES_TOOL && !isAnglesModelId(modelIdentifier)) {
      return NextResponse.json(
        { error: `Model "${modelIdentifier}" is not available in Angles` },
        { status: 400 },
      );
    }

    // Fetch model details from database
    console.log('[generate-image] Fetching model details for:', modelIdentifier);
    const { data: modelData, error: modelError } = await supabase
      .from('models')
      .select('*')
      .eq('identifier', modelIdentifier)
      .eq('type', 'image')
      .eq('is_active', true)
      .single();

    if (modelError || !modelData) {
      console.error('[generate-image] Model not found or error:', modelError?.message || 'Model not found');
      return NextResponse.json(
        { error: `Model "${modelIdentifier}" not found or is inactive` },
        { status: 400 }
      );
    }
    console.log('[generate-image] ✓ Model found:', modelData.name);

    const modelProvider = String(modelData.provider ?? '').toLowerCase();
    if (modelProvider === 'fal') {
      if (!process.env.FAL_KEY) {
        console.error('[generate-image] FAL_KEY not set for Fal model');
        return NextResponse.json(
          { error: 'FAL_KEY environment variable is not set' },
          { status: 500 },
        );
      }
    } else if (modelProvider === 'wavespeed') {
      if (!process.env.WAVESPEED_API_KEY) {
        console.error('[generate-image] WAVESPEED_API_KEY not set');
        return NextResponse.json(
          { error: 'WAVESPEED_API_KEY environment variable is not set' },
          { status: 500 },
        );
      }
    } else if (modelProvider !== 'xai' && modelProvider !== 'gateway') {
      if (!process.env.REPLICATE_API_TOKEN) {
        console.error('[generate-image] REPLICATE_API_TOKEN not set');
        return NextResponse.json(
          { error: 'REPLICATE_API_TOKEN environment variable is not set' },
          { status: 500 },
        );
      }
    }

    // Validate and clamp n against model's max_images
    const maxImages = modelData.max_images != null ? Number(modelData.max_images) : 1;
    const effectiveN = (() => {
      if (!n || n < 1) return 1;
      if (maxImages <= 1) return 1;
      return Math.min(n, maxImages);
    })();
    if (n != null && n > 0 && effectiveN !== n) {
      console.log(`[generate-image] Clamped n from ${n} to ${effectiveN} (model max_images=${maxImages})`);
    }

    const replicateInputDefaults = parseReplicateInputDefaults(modelData.parameters);
    const effectiveQuality =
      quality ??
      (typeof replicateInputDefaults.quality === 'string'
        ? replicateInputDefaults.quality.toLowerCase()
        : null);
    const effectiveResolution =
      resolution ??
      (typeof replicateInputDefaults.resolution === 'string'
        ? replicateInputDefaults.resolution.toLowerCase()
        : null);

    // Compute required credits from quality-aware pricing and image count
    const imageCount = effectiveN;
    const pricingQuote = resolveGenerationPricingQuote({
      model: {
        identifier: modelIdentifier,
        type: 'image',
        model_cost: modelData.model_cost,
        pricing_config: modelData.pricing_config,
      },
      parameters: buildImagePricingParameters({
        quality: effectiveQuality,
        resolution: effectiveResolution,
        size,
        outputQuality: output_quality,
        resolutionPreset: size || resolution,
      }),
      outputCount: imageCount,
    });
    const requiredCredits = pricingQuote.quotedCredits;
    const pricingSnapshot = pricingQuote.pricingSnapshot;
    const studioImageToolRequest = isStudioImageToolTag(tool);
    const studioOutputTier = parseStudioToolOutputTier(formData.get('studio_output_tier'));
    const creditsToReserve = studioImageToolRequest
      ? getStudioToolCredits(studioOutputTier)
      : requiredCredits;

    const hasCredits = await checkUserHasCredits(user.id, creditsToReserve, supabase);
    if (!hasCredits) {
      return NextResponse.json(
        {
          error: 'Insufficient credits.',
          message: `This generation requires ${creditsToReserve} credits (${modelData.name}${imageCount > 1 ? ` × ${imageCount} images` : ''}).`,
        },
        { status: 402 }
      );
    }

    console.log('[generate-image] FormData parsed:', {
      promptLength: prompt?.length || 0,
      referenceImageCount: referenceImageFiles.length,
      referenceImageUrlCount: referenceImageUrlInputs.length,
      referenceImageSizes: referenceImageFiles.map(f => f.size),
      referenceImageTypes: referenceImageFiles.map(f => f.type),
      shouldEnhance,
      aspectRatio,
      size,
      n,
      seed,
      aspect_ratio,
      resolution,
      output_format,
      output_quality,
    });

    // Validate required prompt
    if (!prompt || typeof prompt !== 'string') {
      console.error('[generate-image] Invalid prompt:', { prompt, type: typeof prompt });
      return NextResponse.json(
        { error: 'Prompt is required and must be a string' },
        { status: 400 }
      );
    }
    console.log('[generate-image] ✓ Prompt validated:', prompt.substring(0, 100) + (prompt.length > 100 ? '...' : ''));

    // Upload reference images to storage if provided
    // Store both the buffers (for AI SDK) and URLs (for logging/persistence)
    const referenceImageUrls: string[] = [];
    const referenceImageStoragePaths: string[] = [];
    const replicateGptImage2ReferenceImages: File[] = [];
    
    if (referenceImageUrlInputs.length > 0) {
      console.log(`[generate-image] Processing ${referenceImageUrlInputs.length} reference image URL(s)...`);

      for (let i = 0; i < referenceImageUrlInputs.length; i += 1) {
        const referenceImageUrl = referenceImageUrlInputs[i];

        try {
          const resolved = await resolveFormReferenceImageUrl(referenceImageUrl, {
            modelIdentifier,
            replicateGptImage2ReferenceImages,
          });

          referenceImageUrls.push(resolved.url);
          if (resolved.storagePath) {
            referenceImageStoragePaths.push(resolved.storagePath);
          }

          console.log(`[generate-image] ✓ Reference image URL ${i + 1}:`, resolved.url);
        } catch (error) {
          console.error(`[generate-image] Error processing reference image URL ${i + 1}:`, error);
          return NextResponse.json(
            {
              error: `Failed to process reference image URL ${i + 1}`,
              message: error instanceof Error ? error.message : 'Unknown error',
            },
            { status: 400 },
          );
        }
      }
    }

    if (referenceImageFiles.length > 0) {
      console.log(`[generate-image] Processing ${referenceImageFiles.length} reference image(s)...`);
      
      for (let i = 0; i < referenceImageFiles.length; i++) {
        const referenceImageFile = referenceImageFiles[i];
        
        if (!referenceImageFile || referenceImageFile.size === 0) {
          console.log(`[generate-image] Skipping empty reference image ${i + 1}`);
          continue;
        }
        
        console.log(`[generate-image] Processing reference image ${i + 1}/${referenceImageFiles.length}...`);
      try {
        // Validate file type
        if (!referenceImageFile.type.startsWith('image/')) {
          console.error('[generate-image] Invalid reference image type:', referenceImageFile.type);
          return NextResponse.json(
            { error: 'Reference image must be a valid image file' },
            { status: 400 }
          );
        }

        // Validate file size (max 10MB)
        const maxSize = 10 * 1024 * 1024; // 10MB
        if (referenceImageFile.size > maxSize) {
          console.error('[generate-image] Reference image too large:', referenceImageFile.size, 'bytes');
          return NextResponse.json(
            { error: 'Reference image is too large. Maximum size is 10MB.' },
            { status: 400 }
          );
        }

        // Generate unique filename
        const fileExtension = referenceImageFile.name.split('.').pop() || 'png';
        const timestamp = Date.now();
        const randomStr = Math.random().toString(36).substring(7);
        const filename = `${timestamp}-${randomStr}.${fileExtension}`;
        const storagePath = `${user.id}/reference-images/${filename}`;

          console.log(`[generate-image] Reference image ${i + 1} details:`, {
            originalName: referenceImageFile.name,
            type: referenceImageFile.type,
            size: referenceImageFile.size,
            storagePath,
          });

          // Convert File to ArrayBuffer then to Buffer
          console.log(`[generate-image] Converting reference image ${i + 1} to buffer...`);
          const arrayBuffer = await referenceImageFile.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);
          if (isReplicateGptImage2Model(modelIdentifier)) {
            replicateGptImage2ReferenceImages.push(
              new File([buffer], referenceImageFile.name || filename, {
                type: referenceImageFile.type || 'image/png',
              })
            );
          }
          console.log(`[generate-image] ✓ Buffer ${i + 1} created, size:`, buffer.length, 'bytes');

          // Upload to Supabase storage (for persistence/logging)
          console.log(`[generate-image] Uploading reference image ${i + 1} to Supabase storage...`);
          const uploadStartTime = Date.now();
          const { error: uploadError } = await supabase.storage
            .from('public-bucket')
            .upload(storagePath, buffer, {
              contentType: referenceImageFile.type,
              upsert: false,
            });

          if (uploadError) {
            console.error(`[generate-image] Error uploading reference image ${i + 1}:`, uploadError);
            return NextResponse.json(
              { error: `Failed to upload reference image ${i + 1}`, message: uploadError.message },
              { status: 500 }
            );
          }

          const uploadTime = Date.now() - uploadStartTime;
          console.log(`[generate-image] ✓ Reference image ${i + 1} uploaded in`, uploadTime, 'ms');

          // Store the storage path for database
          referenceImageStoragePaths.push(storagePath);

          // Get public URL (for logging/reference)
          const { data: urlData } = supabase.storage
            .from('public-bucket')
            .getPublicUrl(storagePath);

          referenceImageUrls.push(urlData.publicUrl);
          console.log(`[generate-image] ✓ Reference image ${i + 1} URL:`, urlData.publicUrl);
        } catch (error) {
          console.error(`[generate-image] Error processing reference image ${i + 1}:`, error);
          return NextResponse.json(
            { error: `Failed to process reference image ${i + 1}`, message: error instanceof Error ? error.message : 'Unknown error' },
            { status: 500 }
          );
        }
      }
      
      console.log(`[generate-image] ✓ Processed ${referenceImageUrls.length} reference image(s)`);
    }

    if (referenceImageUrls.length === 0) {
      console.log('[generate-image] No reference images provided');
    }

    if (isQwenImageEditPlusLoraModel(modelIdentifier) && referenceImageUrls.length === 0) {
      return NextResponse.json(
        {
          error: 'Reference image required',
          message: 'Qwen Image Edit Plus requires at least one reference image to edit.',
        },
        { status: 400 },
      );
    }

    // Enhance prompt if requested
    let finalPrompt = prompt;
    if (shouldEnhance === true) {
      console.log('[generate-image] Enhancing prompt for model:', modelIdentifier);
      try {
        const enhanceStartTime = Date.now();

        // Use JSON enhancement for models that support structured prompts
        const jsonSupportedModels = [
          'google/nano-banana',
          'google/nano-banana-pro',
          'google/nano-banana-2',
          'bytedance/seedream-4.5'
        ];

        if (jsonSupportedModels.includes(modelIdentifier)) {
          console.log('[generate-image] Using JSON prompt enhancement for:', modelIdentifier, {
            referenceImagesForEnhance: referenceImageUrls.length,
          });
          finalPrompt = await enhancePromptForJSONModels(prompt, modelIdentifier, {
            imageUrls: referenceImageUrls,
          });
          console.log('[generate-image] ✓ JSON prompt enhanced - returned structured data');
        } else {
          console.log('[generate-image] Using standard prompt enhancement');
          finalPrompt = await enhancePrompt(prompt, 'generate');
          console.log('[generate-image] Enhanced prompt:', finalPrompt.substring(0, 100) + (finalPrompt.length > 100 ? '...' : ''));
        }

        const enhanceTime = Date.now() - enhanceStartTime;
        console.log('[generate-image] ✓ Prompt enhanced in', enhanceTime, 'ms');
      } catch (error) {
        console.error('[generate-image] Error enhancing prompt:', error);
        console.log('[generate-image] Continuing with original prompt');
        // Continue with original prompt if enhancement fails
      }
    } else {
      console.log('[generate-image] Prompt enhancement skipped');
    }

    if (studioImageToolRequest) {
      const studioAspectRatio = aspect_ratio || aspectRatio || 'match_input_image';

      try {
        const studioResult = await generateStudioToolImageWithFallback({
          aspectRatio: studioAspectRatio,
          prompt: finalPrompt,
          referenceImageUrls,
          tool,
        });

        // 4K output auto-upscales to ~4MP and saves only the upscaled image; 1K keeps the generated image.
        let finalImageUrl = studioResult.imageUrl;
        let upscaleStatus: 'skipped' | 'upscaled' | 'failed' = 'skipped';
        let upscaleError: string | null = null;
        if (studioOutputTier === '4k') {
          try {
            finalImageUrl = await upscaleImageUrlTo4mp(studioResult.imageUrl);
            upscaleStatus = 'upscaled';
          } catch (error) {
            upscaleStatus = 'failed';
            upscaleError = error instanceof Error ? error.message : String(error);
            console.warn('[generate-image] Studio tool 4MP upscale failed, keeping original image:', upscaleError);
          }
        }

        const deliveredCredits = getStudioToolCredits(studioOutputTier);
        const autoStrip = await getAutoStripImageMetadata(supabase, user.id);
        const stored = await uploadPreparedGeneratedImage({
          autoStrip,
          index: 0,
          mimeType: 'image/png',
          modelIdentifier: studioResult.deliveredModel,
          remoteUrl: finalImageUrl,
          supabase,
          userId: user.id,
        });

        const studioMetadata = {
          studioToolFallback: {
            deliveredModel: studioResult.deliveredModel,
            fallbackReason: studioResult.fallbackReason ?? null,
            fallbackUsed: studioResult.fallbackUsed,
            requestedModel: studioResult.requestedModel,
          },
          studioToolReferenceUrls: referenceImageUrls,
          studioOutput: {
            tier: studioOutputTier,
            upscale: upscaleStatus,
            upscaleError,
          },
        };

        const { data: savedGeneration, error: saveError } = await supabase
          .from('generations')
          .insert({
            user_id: user.id,
            prompt: finalPrompt,
            supabase_storage_path: stored.storagePath,
            reference_images_supabase_storage_path:
              referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
            aspect_ratio: studioAspectRatio,
            model: studioResult.deliveredModel,
            type: 'image',
            is_public: true,
            tool,
            status: 'completed',
            metadata: studioMetadata,
            quoted_credits: deliveredCredits,
            pricing_snapshot: { strategy: 'studio_tool_flat', tier: studioOutputTier, credits: deliveredCredits },
            character_asset_id: characterAssetId,
            finished_at: new Date().toISOString(),
            ...studioBoardFieldsForIndex(studioBoardFields, 0),
          })
          .select('id')
          .single();

        if (saveError) {
          console.error('[generate-image] Failed to save studio tool generation:', saveError);
        }

        await deductUserCredits(user.id, deliveredCredits, supabase);

        const totalTime = Date.now() - requestStartTime;
        console.log(
          '[generate-image] ✓ Studio tool generation completed in',
          totalTime,
          'ms',
          studioResult.fallbackUsed
            ? `(fallback: ${studioResult.requestedModel} -> ${studioResult.deliveredModel})`
            : '',
        );

        return NextResponse.json({
          image: {
            url: stored.url,
            mimeType: stored.mimeType,
          },
          warnings: [],
          creditsUsed: deliveredCredits,
          generationId: savedGeneration?.id ?? null,
          upscale: upscaleStatus,
          studio: {
            tool,
            requestedModel: studioResult.requestedModel,
            deliveredModel: studioResult.deliveredModel,
            fallbackUsed: studioResult.fallbackUsed,
            tier: studioOutputTier,
            upscale: upscaleStatus,
            upscaleError,
          },
        });
      } catch (studioError) {
        if (isModerationGenerationFailure(studioError)) {
          const message =
            studioError instanceof Error ? studioError.message : 'Content moderation';
          return NextResponse.json(
            {
              error: 'Content moderation',
              message,
              details:
                'The AI model flagged this request. Try different inputs or reference images.',
            },
            { status: 400 },
          );
        }

        throw studioError;
      }
    }

    if (modelProvider === 'wavespeed' && modelIdentifier === 'wavespeed-ai/qwen-image-2.1') {
      const rawFormat = (output_format || 'png').toLowerCase();
      const waveSpeedLoras = parseWaveSpeedLorasFormValue(formData.get('wavespeed_loras'));
      const waveSpeedRequest = buildQwenImage21WaveSpeedRequest({
        prompt: finalPrompt,
        referenceImageUrls,
        aspectRatio: aspectRatio || aspect_ratio || null,
        resolution: resolution || size || null,
        outputFormat: rawFormat,
        seed: seed != null && !Number.isNaN(seed) ? seed : null,
        loras: waveSpeedLoras,
      });
      const requestId = await submitWaveSpeedPrediction(waveSpeedRequest.endpoint, waveSpeedRequest.input);
      const { data: pendingGeneration, error: insertError } = await supabase
        .from('generations')
        .insert({
          user_id: user.id,
          prompt: finalPrompt,
          supabase_storage_path: null,
          reference_images_supabase_storage_path:
            referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
          aspect_ratio: waveSpeedRequest.resolvedAspectRatio,
          model: modelIdentifier,
          type: 'image',
          is_public: true,
          tool: tool || null,
          status: 'pending',
          replicate_prediction_id: requestId,
          fal_request_id: requestId,
          fal_endpoint_id: wavespeedStoredEndpoint(waveSpeedRequest.endpoint),
          quoted_credits: requiredCredits,
          pricing_snapshot: pricingSnapshot,
          character_asset_id: characterAssetId,
          ...studioBoardFieldsForIndex(studioBoardFields, 0),
        })
        .select('id')
        .single();

      if (insertError || !pendingGeneration) {
        console.error('[generate-image] Failed to insert pending WaveSpeed generation:', insertError);
        return NextResponse.json({ error: 'Failed to create pending generation' }, { status: 500 });
      }

      return NextResponse.json(
        {
          status: 'pending',
          predictionId: requestId,
          generationId: pendingGeneration.id,
          message: 'Generation started. Poll GET /api/generate-image/status?predictionId=' + requestId,
        },
        { status: 202 },
      );
    }

    if (modelProvider === 'wavespeed') {
      return NextResponse.json(
        { error: `Unsupported WaveSpeed image model: ${modelIdentifier}` },
        { status: 400 },
      );
    }

    if (modelProvider === 'fal' && isSupportedFalImageModel(modelIdentifier)) {
      const negativePromptField = formData.get('negative_prompt') as string | null;
      const enablePromptExpansion = formData.get('enable_prompt_expansion') !== 'false';
      const enableSafetyChecker = false;
      const rawFormat = (output_format || 'png').toLowerCase();
      const outputFormatResolved: 'png' | 'jpeg' | 'webp' =
        rawFormat === 'jpeg' || rawFormat === 'jpg'
          ? 'jpeg'
          : rawFormat === 'webp'
            ? 'webp'
            : 'png';
      const falRequest = buildFalImageRequest({
        aspectRatio: aspectRatio || aspect_ratio || null,
        enablePromptExpansion,
        enableSafetyChecker,
        modelIdentifier,
        negativePrompt: negativePromptField?.trim() ? negativePromptField : null,
        numImages: effectiveN,
        outputFormat: outputFormatResolved,
        prompt: finalPrompt,
        quality,
        referenceImageUrls,
        resolutionPreset: size || resolution || null,
        seed: seed != null && !Number.isNaN(seed) ? seed : null,
      });
      const { requestId, endpointId: falEndpoint } = await submitFalImageQueue(
        falRequest.endpointId,
        falRequest.input,
      );

      const { data: pendingGeneration, error: insertError } = await supabase
        .from('generations')
        .insert({
          user_id: user.id,
          prompt: finalPrompt,
          supabase_storage_path: null,
          reference_images_supabase_storage_path:
            referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
          aspect_ratio: falRequest.resolvedAspectRatio,
          model: modelIdentifier,
          type: 'image',
          is_public: true,
          tool: tool || null,
          status: 'pending',
          replicate_prediction_id: requestId,
          fal_endpoint_id: falEndpoint,
          quoted_credits: requiredCredits,
          pricing_snapshot: pricingSnapshot,
          character_asset_id: characterAssetId,
          ...studioBoardFieldsForIndex(studioBoardFields, 0),
        })
        .select('id')
        .single();

      if (insertError || !pendingGeneration) {
        console.error('[generate-image] Failed to insert pending Fal generation:', insertError);
        return NextResponse.json({ error: 'Failed to create pending generation' }, { status: 500 });
      }

      return NextResponse.json(
        {
          status: 'pending',
          predictionId: requestId,
          generationId: pendingGeneration.id,
          message: 'Generation started. Poll GET /api/generate-image/status?predictionId=' + requestId,
        },
        { status: 202 },
      );
    }

    if (modelProvider === 'fal') {
      return NextResponse.json(
        { error: `Unsupported Fal image model: ${modelIdentifier}` },
        { status: 400 },
      );
    }

    // Prepare generateImage options
    console.log('[generate-image] Preparing generation options...');
    const isNanoBananaFamily = ['google/nano-banana', 'google/nano-banana-pro', 'google/nano-banana-2'].includes(modelIdentifier);
    const replicateReferenceImageInput = buildReplicateReferenceImageInput(modelIdentifier, referenceImageUrls);
    const replicateReferenceImageStoragePaths = isQwenImageEditPlusLoraModel(modelIdentifier)
      ? referenceImageStoragePaths.slice(0, 1)
      : replicateReferenceImageInput.usedReferenceImageUrls.length === referenceImageUrls.length
        ? referenceImageStoragePaths
        : referenceImageStoragePaths.slice(0, replicateReferenceImageInput.usedReferenceImageUrls.length);

    // For image-editor-style edits with references, default nano-banana family to input image ratio
    if (isNanoBananaFamily && referenceImageUrls.length > 0 && !aspect_ratio && !aspectRatio) {
      aspect_ratio = 'match_input_image';
      console.log('[generate-image] Applied default aspect_ratio=match_input_image for nano-banana family edit flow');
    }

    if (isQwenImageEditPlusLoraModel(modelIdentifier) && referenceImageUrls.length > 0 && !aspect_ratio && !aspectRatio) {
      aspect_ratio = 'match_input_image';
      console.log('[generate-image] Applied default aspect_ratio=match_input_image for Qwen Image Edit Plus');
    }
    
    // Initialize model based on provider
    let imageModel;
    const provider = modelProvider;
    
    if (provider === 'gateway') {
      // A provider/model string routes through Vercel AI Gateway and uses
      // AI_GATEWAY_API_KEY or the deployment's VERCEL_OIDC_TOKEN.
      imageModel = modelIdentifier;
      console.log('[generate-image] Using Vercel AI Gateway with model:', modelIdentifier);
    } else if (provider === 'xai') {
      // xAI Grok model
      const modelIdentifierOnly = modelIdentifier.replace('xai/', '');
      imageModel = xai.image(modelIdentifierOnly);
      console.log('[generate-image] Using xAI provider with model:', modelIdentifierOnly);
    } else {
      // Default to Replicate
      imageModel = replicate.image(modelIdentifier as string);
      console.log('[generate-image] Using Replicate provider');
    }
    
    // Check if we're using JSON prompt for supported models
    const jsonSupportedModels = [
      'google/nano-banana',
      'google/nano-banana-pro',
      'google/nano-banana-2',
      'bytedance/seedream-4.5'
    ];
    const usingJSONPrompt = jsonSupportedModels.includes(modelIdentifier) && shouldEnhance;

    console.log('[generate-image] Prompt type:', usingJSONPrompt ? 'JSON structured' : 'regular text');
    console.log('[generate-image] Final prompt length:', finalPrompt.length, 'characters');

    const useDirectXaiEdits = shouldUseDirectXaiImageEdits(
      provider,
      modelIdentifier,
      referenceImageUrls.length,
    );
    const xaiEditsQuality = resolveXaiImageQuality(modelIdentifier, effectiveQuality);
    const xaiEditsResolution =
      effectiveResolution && ['1k', '2k'].includes(effectiveResolution)
        ? (effectiveResolution as '1k' | '2k')
        : null;

    // Use the selected model identifier
    const generateOptions: Parameters<typeof generateImage>[0] = {
      model: imageModel,
      prompt: finalPrompt,
    };

    // Add optional parameters if provided
    const isXaiImageProvider = provider === 'xai' || provider === 'gateway';
    if (isXaiImageProvider) {
      const resolvedXaiAspectRatio = resolveXaiAspectRatio(aspectRatio || aspect_ratio);
      if (resolvedXaiAspectRatio && resolvedXaiAspectRatio !== 'auto') {
        generateOptions.aspectRatio = resolvedXaiAspectRatio as `${number}:${number}`;
        console.log('[generate-image] xAI aspect ratio set:', resolvedXaiAspectRatio, '(from', aspectRatio || aspect_ratio, ')');
      } else if (resolvedXaiAspectRatio === 'auto') {
        console.log('[generate-image] xAI aspect ratio omitted (auto)');
      }
    } else if (aspectRatio && /^\d+:\d+$/.test(aspectRatio)) {
      generateOptions.aspectRatio = aspectRatio as `${number}:${number}`;
      console.log('[generate-image] Aspect ratio set:', aspectRatio);
    }

    if (size && /^\d+x\d+$/.test(size)) {
      generateOptions.size = size as `${number}x${number}`;
      console.log('[generate-image] Size set:', size);
    }

    if (effectiveN > 1) {
      generateOptions.n = effectiveN;
      console.log('[generate-image] Number of images set:', effectiveN);
    }

    if (seed && typeof seed === 'number') {
      generateOptions.seed = seed;
      console.log('[generate-image] Seed set:', seed);
    }

    // Add provider-specific options
    generateOptions.providerOptions = {};
    
    if (provider === 'xai' || provider === 'gateway') {
      // xAI/Grok provider options
      console.log('[generate-image] Setting up xAI provider options');
      generateOptions.providerOptions.xai = {
        ...(xaiEditsQuality && { quality: xaiEditsQuality }),
        ...(xaiEditsResolution && { resolution: xaiEditsResolution }),
        ...(seed && { seed }),
      };
    } else {
      // Replicate provider options
      console.log('[generate-image] Setting up Replicate provider options');
      if (isReplicateGptImage2Model(modelIdentifier)) {
        const gptImage2Request = buildReplicateGptImage2Input({
          aspectRatio: aspect_ratio || aspectRatio,
          background,
          moderation,
          numberOfImages: effectiveN,
          outputFormat: output_format,
          prompt: finalPrompt,
          quality,
          referenceImages: replicateGptImage2ReferenceImages,
        });
        const replicateProviderOptions = { ...gptImage2Request.input };
        delete replicateProviderOptions.prompt;
        generateOptions.providerOptions.replicate = replicateProviderOptions as never;
      } else if (isQwenImageEditPlusLoraModel(modelIdentifier)) {
        const qwenEditRequest = buildReplicateQwenImageEditPlusInput({
          aspectRatio: aspect_ratio || aspectRatio,
          defaults: replicateInputDefaults,
          goFast: go_fast,
          loraScale: lora_scale,
          outputFormat: output_format,
          outputQuality: output_quality,
          prompt: finalPrompt,
          referenceImageUrls,
        });
        const replicateProviderOptions = { ...qwenEditRequest.input };
        delete replicateProviderOptions.prompt;
        generateOptions.providerOptions.replicate = replicateProviderOptions as never;
      } else if (modelUsesDimensions(modelData.parameters)) {
        // Model expects width/height (e.g. prunaai/z-image-turbo)
        const aspectValue = aspect_ratio || aspectRatio;
        const dims =
          width != null && height != null && width > 0 && height > 0
            ? { width, height }
            : aspectRatioToDimensions(aspectValue || '1:1');
        console.log('[generate-image] Model uses dimensions, mapped:', dims);
        generateOptions.providerOptions.replicate = {
          width: dims.width,
          height: dims.height,
          ...(resolution && { resolution }),
          ...(quality && { quality }),
          ...(output_quality != null && Number.isFinite(output_quality) && { output_quality }),
          ...(output_format && { output_format }),
          ...(moderation && { moderation }),
          ...(background && { background }),
          ...replicateReferenceImageInput.input,
        };
      } else {
        // Model expects aspect_ratio (e.g. nano-banana)
        generateOptions.providerOptions.replicate = {
          ...(aspect_ratio && { aspect_ratio }),
          ...(resolution && { resolution }),
          ...(quality && { quality }),
          ...(output_quality != null && Number.isFinite(output_quality) && { output_quality }),
          ...(output_format && { output_format }),
          ...(moderation && { moderation }),
          ...(background && { background }),
          ...replicateReferenceImageInput.input,
          // Flux 2 Dev: disable safety checker to avoid NSFW content detection blocking valid images
          ...(modelIdentifier === 'black-forest-labs/flux-2-dev' && { disable_safety_checker: true }),
        };
      }
      applyMinimalReplicateImageModeration(
        modelIdentifier,
        generateOptions.providerOptions.replicate as Record<string, unknown>,
      );
    }

    console.log('[generate-image] Generation options:', {
      model: modelIdentifier,
      modelName: modelData.name,
      promptType: 'string',
      promptText: finalPrompt.substring(0, 100) + (finalPrompt.length > 100 ? '...' : ''),
      promptLength: finalPrompt.length,
      referenceImageCount: referenceImageUrls.length,
      referenceImageUrls: referenceImageUrls.length > 0 ? referenceImageUrls : 'none',
      imageInputInProviderOptions: referenceImageUrls.length > 0
        ? `[${referenceImageUrls.map(url => url.substring(0, 50)).join(', ')}...]` 
        : 'none',
      aspectRatio: generateOptions.aspectRatio || 'default',
      size: generateOptions.size || 'default',
      n: generateOptions.n || 1,
      seed: generateOptions.seed || 'none',
      providerOptions: generateOptions.providerOptions,
    });

    // Generate the image(s)
    console.log('[generate-image] Starting image generation...');
    const generationStartTime = Date.now();
    let result;
    try {
      if (useDirectXaiEdits) {
        // Gateway multi-ref editing does not reliably forward all source images to xAI.
        // Use the native /v1/images/edits endpoint with an explicit images[] payload instead.
        console.log('[generate-image] Calling xAI edits API directly:', {
          model: modelIdentifier,
          imageCount: referenceImageUrls.length,
          n: effectiveN,
          provider,
        });
        const outputBase64Images = await callXaiImageEdits({
          modelIdentifier,
          prompt: finalPrompt,
          referenceImageUrls,
          n: effectiveN,
          aspectRatio: aspectRatio || aspect_ratio,
          quality: xaiEditsQuality,
          resolution: xaiEditsResolution,
        });
        result = toXaiGenerateImageResult(outputBase64Images) as unknown as Awaited<
          ReturnType<typeof generateImage>
        >;
      } else if (provider === 'xai' || provider === 'gateway') {
        result = await generateImage(generateOptions);
      } else {
        const replicateClient = new Replicate({
          auth: process.env.REPLICATE_API_TOKEN,
        });

        const replicateProviderOptions = (generateOptions.providerOptions?.replicate ?? {}) as Record<string, unknown>;
        let replicateResolvedAspectRatio: string | null = aspectRatio || aspect_ratio || null;
        const replicateInput: Record<string, unknown> = isReplicateGptImage2Model(modelIdentifier)
          ? (() => {
              const gptImage2Request = buildReplicateGptImage2Input({
                aspectRatio: aspect_ratio || aspectRatio,
                background,
                moderation,
                numberOfImages: effectiveN,
                outputFormat: output_format,
                prompt: finalPrompt,
                quality,
                referenceImages: replicateGptImage2ReferenceImages,
              });
              replicateResolvedAspectRatio = gptImage2Request.resolvedAspectRatio;
              return gptImage2Request.input;
            })()
          : isQwenImageEditPlusLoraModel(modelIdentifier)
            ? (() => {
                const qwenEditRequest = buildReplicateQwenImageEditPlusInput({
                  aspectRatio: aspect_ratio || aspectRatio,
                  defaults: replicateInputDefaults,
                  goFast: go_fast,
                  loraScale: lora_scale,
                  outputFormat: output_format,
                  outputQuality: output_quality,
                  prompt: finalPrompt,
                  referenceImageUrls,
                });
                replicateResolvedAspectRatio = qwenEditRequest.resolvedAspectRatio;
                return qwenEditRequest.input;
              })()
          : {
              prompt: finalPrompt,
              ...(generateOptions.n && { num_outputs: generateOptions.n }),
              ...(generateOptions.seed && { seed: generateOptions.seed }),
              ...(generateOptions.size && { size: generateOptions.size }),
              ...(replicateInputDefaults && Object.keys(replicateInputDefaults).length > 0 ? replicateInputDefaults : {}),
              ...replicateProviderOptions,
            };

        // Enable Google grounding features for nano-banana 2
        if (modelIdentifier === 'google/nano-banana-2') {
          replicateInput.google_search = true;
          replicateInput.image_search = true;
        }
        applyMinimalReplicateImageModeration(modelIdentifier, replicateInput);

        // Fallback mapping if only generic aspectRatio was set.
        if (!('aspect_ratio' in replicateInput) && generateOptions.aspectRatio) {
          replicateInput.aspect_ratio = generateOptions.aspectRatio;
        }

        const webhookBase = process.env.REPLICATE_WEBHOOK_BASE_URL?.replace(/\/$/, '');

        if (webhookBase) {
          const webhookUrl = `${webhookBase}/api/webhooks/replicate`;
          console.log('[generate-image] Using Replicate async + webhook:', { model: modelIdentifier, webhookUrl });

          // Replicate predictions.create: use "version" (POST /predictions) when identifier has version,
          // otherwise use "model" (POST /models/owner/name/predictions). The model-in-URL path 404s for versioned refs.
          const replicateModelMatch = (modelIdentifier as string).match(/^([^/]+\/[^:]+):(.+)$/);
          const prediction = await replicateClient.predictions.create(
            replicateModelMatch
              ? { version: replicateModelMatch[2], input: replicateInput, webhook: webhookUrl, webhook_events_filter: ['completed'] }
              : { model: modelIdentifier as `${string}/${string}`, input: replicateInput, webhook: webhookUrl, webhook_events_filter: ['completed'] }
          );

          const { data: pendingGeneration, error: insertError } = await supabase
            .from('generations')
            .insert({
              user_id: user.id,
              prompt: finalPrompt,
              supabase_storage_path: null,
              reference_images_supabase_storage_path: replicateReferenceImageStoragePaths.length > 0 ? replicateReferenceImageStoragePaths : null,
              aspect_ratio: replicateResolvedAspectRatio,
              model: modelIdentifier,
              type: 'image',
              is_public: true,
              character_asset_id: characterAssetId,
              tool: tool || null,
              status: 'pending',
              replicate_prediction_id: prediction.id,
              quoted_credits: requiredCredits,
              pricing_snapshot: pricingSnapshot,
              ...studioBoardFieldsForIndex(studioBoardFields, 0),
            })
            .select('id')
            .single();

          if (insertError || !pendingGeneration) {
            console.error('[generate-image] Failed to insert pending generation:', insertError);
            throw new Error('Failed to create pending generation');
          }

          return NextResponse.json(
            {
              status: 'pending',
              predictionId: prediction.id,
              generationId: pendingGeneration.id,
              message: 'Generation started. Poll GET /api/generate-image/status?predictionId=' + prediction.id,
            },
            { status: 202 }
          );
        }

        console.log('[generate-image] Using Replicate polling mode:', {
          model: modelIdentifier,
          inputKeys: Object.keys(replicateInput),
        });

        const syncResult = await runReplicatePollingImageGeneration({
          aspectRatio: replicateResolvedAspectRatio,
          modelIdentifier,
          prompt: finalPrompt,
          referenceImageStoragePaths,
          replicateInput,
          requiredCredits,
          skipCreditCheck: true,
          studioBoardFields,
          supabase,
          tool: tool || null,
          userId: user.id,
        });

        const generationTime = Date.now() - generationStartTime;
        const totalTime = Date.now() - requestStartTime;
        console.log('[generate-image] ✓ Image generation completed in', generationTime, 'ms');
        console.log('[generate-image] ✓ Persisted', syncResult.images.length, 'image(s) from polling mode');
        console.log('[generate-image] ===== Request completed successfully in', totalTime, 'ms =====');

        if (syncResult.images.length > 1) {
          return NextResponse.json({
            images: syncResult.images.map((image) => ({
              url: image.url,
              mimeType: image.mimeType,
            })),
            warnings: [],
            creditsUsed: syncResult.creditsUsed,
          });
        }

        return NextResponse.json({
          image: {
            url: syncResult.images[0].url,
            mimeType: syncResult.images[0].mimeType,
          },
          warnings: [],
          creditsUsed: syncResult.creditsUsed,
        });
      }
    } catch (genError: unknown) {
      const generationTime = Date.now() - generationStartTime;
      console.error('[generate-image] Generation failed after', generationTime, 'ms');
      
      // Extract Replicate error if available
      if (genError && typeof genError === 'object' && 'responseBody' in genError && typeof genError.responseBody === 'string') {
        try {
          const replicateResponse = JSON.parse(genError.responseBody);
          if (replicateResponse.error) {
            const replicateError = String(replicateResponse.error);
            console.error('[generate-image] Replicate error:', replicateError);
            if (isContentModerationMessage(replicateError)) {
              return NextResponse.json(
                {
                  error: 'Content moderation',
                  message: replicateError,
                  details: 'The AI model flagged this request. Try different inputs or reference images.',
                },
                { status: 400 }
              );
            }
            return NextResponse.json(
              {
                error: 'Failed to generate image',
                message: replicateError,
              },
              { status: 400 }
            );
          }
        } catch {
          // Fall through to generic error
        }
      }

      const errorMessage = genError instanceof Error ? genError.message : String(genError);
      if (isContentModerationMessage(errorMessage)) {
        return NextResponse.json(
          {
            error: 'Content moderation',
            message: errorMessage,
            details: 'The AI model flagged this request. Try different inputs or reference images.',
          },
          { status: 400 }
        );
      }

      // Re-throw for generic error handler
      throw genError;
    }
    const generationTime = Date.now() - generationStartTime;
    console.log('[generate-image] ✓ Image generation completed in', generationTime, 'ms');
    
    if (result.images && result.images.length > 0) {
      console.log('[generate-image] Generated', result.images.length, 'image(s)');
    } else if (result.image) {
      console.log('[generate-image] Generated 1 image');
      console.log('[generate-image] Image base64 length:', result.image.base64.length);
    } else {
      console.error('[generate-image] No image in result');
    }
    
    if (result.warnings && result.warnings.length > 0) {
      console.warn('[generate-image] Warnings:', result.warnings);
    }

    // Helper function to upload image to storage and get URL and path
    const autoStrip = await getAutoStripImageMetadata(supabase, user.id);
    const uploadImageToStorage = async (base64Image: string, index?: number): Promise<{ url: string; storagePath: string }> => {
      const uploadStartTime = Date.now();
      console.log(`[generate-image] Uploading generated image ${index !== undefined ? `#${index + 1}` : ''} to storage...`);

      const stored = await uploadPreparedGeneratedImage({
        autoStrip,
        base64: base64Image,
        index: index ?? 0,
        mimeType: 'image/png',
        modelIdentifier,
        supabase,
        userId: user.id,
      });

      const uploadTime = Date.now() - uploadStartTime;
      console.log(`[generate-image] ✓ Generated image ${index !== undefined ? `#${index + 1}` : ''} uploaded in`, uploadTime, 'ms');
      console.log(`[generate-image] ✓ Generated image ${index !== undefined ? `#${index + 1}` : ''} URL:`, stored.url);
      return { url: stored.url, storagePath: stored.storagePath };
    };

    // Helper function to save generation data to database
    const saveGenerationToDatabase = async (
      storagePath: string,
      referenceStoragePaths?: string[],
      imageIndex = 0,
    ) => {
      try {
        console.log('[generate-image] Saving generation to database...');
        
        const generationData = {
          user_id: user.id,
          prompt: finalPrompt, // Use the final prompt (enhanced if applicable)
          supabase_storage_path: storagePath,
          reference_images_supabase_storage_path: referenceStoragePaths && referenceStoragePaths.length > 0 
            ? referenceStoragePaths 
            : null,
          aspect_ratio: aspectRatio || aspect_ratio || null,
          model: modelIdentifier,
          type: 'image', // You can customize this based on your needs
          is_public: true, // Default from schema, but explicitly set
          tool: tool || null,
          quoted_credits: requiredCredits,
          pricing_snapshot: pricingSnapshot,
          character_asset_id: characterAssetId,
          ...studioBoardFieldsForIndex(studioBoardFields, imageIndex),
        };

        const { data: savedData, error: saveError } = await supabase
          .from('generations')
          .insert(generationData)
          .select()
          .single();

        if (saveError) {
          console.error('[generate-image] Error saving generation to database:', saveError);
          // Don't throw - we don't want to fail the request if database save fails
          return null;
        } else {
          console.log('[generate-image] ✓ Generation saved to database with ID:', savedData?.id);
          return savedData ?? null;
        }
      } catch (error) {
        console.error('[generate-image] Exception saving generation to database:', error);
        // Don't throw - we don't want to fail the request if database save fails
      }
      return null;
    };

    // Upload generated image(s) to storage and return URLs
    console.log('[generate-image] Uploading generated image(s) to storage...');
    const uploadStartTime = Date.now();
    
    if (result.images && result.images.length > 0) {
      // Multiple images
      console.log('[generate-image] Processing', result.images.length, 'images...');
      const imageResults = await Promise.all(
        result.images.map((img, index) => uploadImageToStorage(img.base64, index))
      );

      const imageUrls = imageResults.map(r => r.url);
      const imageStoragePaths = imageResults.map(r => r.storagePath);

      // Save each generation to database
      const savedGenerations = await Promise.all(
        imageStoragePaths.map((storagePath, imageIndex) =>
          saveGenerationToDatabase(
            storagePath,
            provider === 'xai' || provider === 'gateway'
              ? referenceImageStoragePaths.slice(0, provider === 'gateway' ? 3 : undefined)
              : replicateReferenceImageStoragePaths,
            imageIndex,
          )
        )
      );

      const totalUploadTime = Date.now() - uploadStartTime;
      const totalTime = Date.now() - requestStartTime;
      console.log('[generate-image] ✓ All images uploaded in', totalUploadTime, 'ms');

      await deductUserCredits(user.id, requiredCredits, supabase);
      console.log('[generate-image] ✓ Credits deducted:', requiredCredits);
      console.log('[generate-image] ===== Request completed successfully in', totalTime, 'ms =====');

      return NextResponse.json({
        images: imageUrls.map((url) => ({
          url,
          mimeType: 'image/png',
        })),
        warnings: result.warnings,
        creditsUsed: requiredCredits,
        generationIds: savedGenerations.map((generation) => generation?.id).filter(Boolean),
      });
    } else if (result.image) {
      // Single image
      const { url: imageUrl, storagePath: imageStoragePath } = await uploadImageToStorage(result.image.base64);

      // Save generation to database
      const savedGeneration = await saveGenerationToDatabase(
        imageStoragePath,
        provider === 'xai' || provider === 'gateway'
          ? referenceImageStoragePaths.slice(0, provider === 'gateway' ? 3 : undefined)
          : replicateReferenceImageStoragePaths,
      );

      const totalUploadTime = Date.now() - uploadStartTime;
      const totalTime = Date.now() - requestStartTime;
      console.log('[generate-image] ✓ Image uploaded in', totalUploadTime, 'ms');

      await deductUserCredits(user.id, requiredCredits, supabase);
      console.log('[generate-image] ✓ Credits deducted:', requiredCredits);
      console.log('[generate-image] ===== Request completed successfully in', totalTime, 'ms =====');

      return NextResponse.json({
        image: {
          url: imageUrl,
          mimeType: 'image/png',
        },
        warnings: result.warnings,
        providerMetadata: result.providerMetadata,
        creditsUsed: requiredCredits,
        generationId: savedGeneration?.id ?? null,
      });
    } else {
      console.error('[generate-image] No image in result object');
      return NextResponse.json(
        { error: 'No image generated' },
        { status: 500 }
      );
    }
  } catch (error) {
    const totalTime = Date.now() - requestStartTime;
    console.error('[generate-image] ===== Error occurred after', totalTime, 'ms =====');
    console.error('[generate-image] Error details:', error);
    await recordGenerationFailure({
      error,
      stage: 'submit',
      model: failureContext.model,
      userId: failureContext.userId,
      generationType: 'image',
      metadata: { route: 'generate-image' },
    });
    
    if (isFalAccountFailure(error)) {
      console.error(
        '[generate-image] FAL ACCOUNT FAILURE — every fal model is down until this is fixed:',
        formatFalClientError(error)
      );
      return NextResponse.json(
        {
          error: 'Model temporarily unavailable',
          message: FAL_ACCOUNT_FAILURE_USER_MESSAGE,
        },
        { status: 503 }
      );
    }

    // Handle AI SDK specific errors
    if (error instanceof Error) {
      const message = formatFalClientError(error);
      console.error('[generate-image] Error message:', message);
      console.error('[generate-image] Error stack:', error.stack);
      return NextResponse.json(
        { 
          error: 'Failed to generate image',
          message,
        },
        { status: 500 }
      );
    }

    console.error('[generate-image] Unknown error type:', typeof error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// Optional: Add GET method for health check or documentation
export async function GET() {
  return NextResponse.json({
    message: 'Image Generation API',
    defaultModel: DEFAULT_IMAGE_MODEL_IDENTIFIER,
    asyncWebhooks: !!process.env.REPLICATE_WEBHOOK_BASE_URL,
    asyncFalQwen: !!process.env.FAL_KEY,
    note:
      process.env.REPLICATE_WEBHOOK_BASE_URL || process.env.FAL_KEY
        ? 'Async mode: POST may return 202 with predictionId; poll GET /api/generate-image/status?predictionId=... (Replicate webhooks and/or Fal image queues).'
        : undefined,
    usage: {
      method: 'POST',
      contentType: 'multipart/form-data',
      body: {
        prompt: 'string (required) - Text description of the image to generate',
        model: `string (optional) - Model identifier from database (defaults to "${DEFAULT_IMAGE_MODEL_IDENTIFIER}")`,
        enhancePrompt: 'boolean (optional) - If true, enhances the prompt using AI before generation',
        referenceImage: 'File (optional) - Reference image file to upload',
        aspectRatio: 'string (optional) - Aspect ratio (e.g., "16:9", "1:1")',
        size: 'string (optional) - Size in format "widthxheight"',
        n: 'number (optional) - Number of images to generate',
        seed: 'number (optional) - Seed for reproducible results',
        aspect_ratio: 'string (optional) - Replicate-specific aspect ratio',
        resolution: 'string (optional) - Output resolution',
        output_format: 'string (optional) - Output format (jpg, png, webp)',
      },
      response: {
        image: {
          url: 'string - Public URL of the generated image',
          mimeType: 'string - MIME type of the image',
        },
        images: 'array - Array of image objects (if multiple images generated)',
      },
    },
  });
}
