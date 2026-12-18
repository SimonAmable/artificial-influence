import Replicate from 'replicate';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedRequestContext } from '@/lib/server/request-auth';
import { recordGenerationFailure } from '@/lib/server/record-generation-failure';
import { authContextFailureResponse } from '@/lib/server/require-active-user';
import { checkUserHasCredits, deductUserCreditsUpTo } from '@/lib/credits';
import { inferStoragePathFromUrl } from '@/lib/assets/library';
import {
  buildFalKlingMotionControlRequest,
  buildFalVideoRequest,
  isSupportedFalVideoModel,
  normalizeFalVideoModelIdentifier,
  shouldRouteSeedance25ToFal,
  submitFalVideoQueue,
} from '@/lib/server/fal-video';
import {
  parseFaceLockMode,
  resolveFaceLockImageUrl,
  shouldRouteMotionCopyToFal,
} from '@/lib/motion-copy/face-lock';
import { resolveWan27Replicate } from '@/lib/server/wan-2.7-replicate';
import {
  buildWan30WaveSpeedRequest,
  submitWaveSpeedPrediction,
  wavespeedStoredEndpoint,
} from '@/lib/server/wavespeed-video';
import { buildH3HighspeedWaveSpeedRequest } from '@/lib/server/wavespeed-h3-highspeed-request';
import { buildMinimaxH3ReplicateInput } from '@/lib/server/minimax-h3-replicate';
import { applyMinimalReplicateVideoModeration } from '@/lib/server/minimal-moderation';
import {
  isHappyHorseModelIdentifier,
  isMotionCopyModelIdentifier,
  isWan30ModelIdentifier,
  normalizeMotionCopyModelIdentifier,
  usesFalMultimodalVideoInputs,
} from '@/lib/constants/models';
import { resolveVideoPricingQuote } from '@/lib/video-pricing';
import {
  GENJUTSU_BASE_MODEL,
  GENJUTSU_UI_MODEL,
  isGenjutsuModelIdentifier,
} from '@/lib/video/genjutsu/constants';
import { resolveGenjutsuDuration } from '@/lib/video/genjutsu/duration';
import { buildGenjutsuPrompt } from '@/lib/video/genjutsu/prompt';
import { buildGenjutsuFalRequest } from '@/lib/video/genjutsu/request';
import { enhanceGenjutsuPrompt } from '@/lib/prompt-enhancement';
import {
  getVideoReferenceAudioConfig,
  isSupportedVideoReferenceAudioUrl,
} from '@/lib/utils/video-reference-audio';
import { assertStudioProjectOwned } from '@/lib/studio/database-server';
import {
  parseStudioBoardFieldsFromJson,
  studioBoardFieldsForIndex,
} from '@/lib/studio/form-data';

function collectStoragePaths(values: unknown[]): string[] {
  const paths = values.flatMap((value) => {
    if (typeof value === 'string') {
      const storagePath = inferStoragePathFromUrl(value);
      return storagePath ? [storagePath] : [];
    }

    if (Array.isArray(value)) {
      return collectStoragePaths(value);
    }

    return [];
  });

  return [...new Set(paths)];
}

export async function POST(request: NextRequest) {
  const requestStartTime = Date.now();
  const failureContext: { userId: string | null; model: string | null } = { userId: null, model: null };
  console.log('[generate-video-test] ===== Request started =====');
  
  try {
    // Get authenticated user
    const { supabase, user, error: authError } = await getAuthenticatedRequestContext(
      request,
      ['generations:write'],
    );
    
    if (authError || !user) {
      console.error('[generate-video-test] Authentication failed:', authError?.message || 'No user');
      return authContextFailureResponse(authError);
    }
    console.log('[generate-video-test] ✓ User authenticated:', { userId: user.id });
    failureContext.userId = user.id;

    // Parse JSON body
    const body = await request.json();
    const {
      model,
      prompt,
      image,
      first_frame_image,
      last_frame,
      negative_prompt,
      characterAssetId: requestedCharacterAssetId,
      sourceGenerationId,
      ...otherParams
    } = body;

    const studioBoardFields = parseStudioBoardFieldsFromJson(body as Record<string, unknown>);
    delete otherParams.studioProjectId;
    delete otherParams.studioX;
    delete otherParams.studioY;
    delete otherParams.studioWidth;
    delete otherParams.studioHeight;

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
    if (typeof requestedCharacterAssetId === 'string' && requestedCharacterAssetId.length > 0) {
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
    } else if (typeof sourceGenerationId === 'string' && sourceGenerationId.length > 0) {
      const { data: sourceGeneration } = await supabase
        .from('generations')
        .select('character_asset_id')
        .eq('id', sourceGenerationId)
        .eq('user_id', user.id)
        .maybeSingle();
      characterAssetId = sourceGeneration?.character_asset_id ?? null;
    }

    console.log('[generate-video-test] Request params:', {
      model,
      promptLength: prompt?.length || 0,
      hasImage: !!image,
      hasFirstFrame: !!first_frame_image,
      hasLastFrame: !!last_frame,
      otherParams,
    });

    // Validate required fields
    if (!model || typeof model !== 'string') {
      return NextResponse.json(
        { error: 'Model identifier is required' },
        { status: 400 }
      );
    }

    const normalizedModel =
      typeof model === 'string' ? normalizeMotionCopyModelIdentifier(model) ?? model : model;
    const isGenjutsu = isGenjutsuModelIdentifier(normalizedModel);
    const catalogModelIdentifier = isGenjutsu
      ? GENJUTSU_BASE_MODEL
      : normalizeFalVideoModelIdentifier(normalizedModel) ?? normalizedModel;
    const storedModelIdentifier = isGenjutsu ? GENJUTSU_UI_MODEL : catalogModelIdentifier;
    failureContext.model = storedModelIdentifier;
    const isMotionCopy = isMotionCopyModelIdentifier(normalizedModel);
    const motionCopyImage = image || body.imagePublicUrl;
    const motionCopyVideo = body.video || body.videoPublicUrl;
    const sourceDurationSecondsRaw = body.sourceDurationSeconds;
    const sourceDurationSeconds =
      typeof sourceDurationSecondsRaw === 'number' && Number.isFinite(sourceDurationSecondsRaw)
        ? sourceDurationSecondsRaw
        : typeof sourceDurationSecondsRaw === 'string' && sourceDurationSecondsRaw.trim().length > 0
          ? Number(sourceDurationSecondsRaw)
          : null;
    const hasMotionCopyInputs = isMotionCopy && motionCopyImage && motionCopyVideo;
    const hasInputVideo = typeof body.video === 'string' || typeof body.videoPublicUrl === 'string';
    const hasReferenceVideo =
      typeof body.reference_video === 'string' ||
      (Array.isArray(body.reference_videos) && body.reference_videos.some((value: unknown) => typeof value === 'string'));
    const falReferenceVideos = [
      ...(Array.isArray(body.reference_videos) ? body.reference_videos : []),
      typeof body.reference_video === 'string' ? body.reference_video : null,
      typeof body.video === 'string' ? body.video : null,
      typeof body.videoPublicUrl === 'string' ? body.videoPublicUrl : null,
    ].filter((value: unknown): value is string => typeof value === 'string' && value.length > 0);
    const falReferenceVideo = falReferenceVideos[0] ?? null;
    const falReferenceAudios = [
      ...(Array.isArray(body.reference_audios) ? body.reference_audios : []),
      typeof otherParams.audio === 'string' ? otherParams.audio : null,
    ].filter((value: unknown): value is string => typeof value === 'string' && value.length > 0);
    const falEndImageUrl = [
      typeof last_frame === 'string' ? last_frame : null,
      typeof body.last_frame_image === 'string' ? body.last_frame_image : null,
      typeof otherParams.last_frame_image === 'string' ? otherParams.last_frame_image : null,
      typeof otherParams.end_image === 'string' ? otherParams.end_image : null,
    ].find((value): value is string => typeof value === 'string' && value.length > 0) ?? null;
    const isFalMultimodalVideo = usesFalMultimodalVideoInputs(catalogModelIdentifier);
    const wanAcceptsReferenceVideo = isWan30ModelIdentifier(catalogModelIdentifier);
    const seedance25UsesFal = shouldRouteSeedance25ToFal({
      hasReferenceVideo: falReferenceVideos.length > 0,
      modelIdentifier: catalogModelIdentifier,
    });
    const useFalReferenceBundle = isFalMultimodalVideo || seedance25UsesFal;
    const isHappyHorse = isHappyHorseModelIdentifier(catalogModelIdentifier);
    const falMultimodalReferenceImages = Array.isArray(body.reference_images)
      ? body.reference_images.filter(
          (value: unknown): value is string => typeof value === 'string' && value.length > 0,
        )
      : [];
    const hasFalMultimodalReferenceInputs =
      isFalMultimodalVideo && falMultimodalReferenceImages.length > 0;
    const hasHappyHorseStartImage =
      isHappyHorse &&
      (typeof image === 'string' && image.length > 0 ||
        typeof first_frame_image === 'string' && first_frame_image.length > 0);
    const genjutsuHasInputs = isGenjutsu && falMultimodalReferenceImages.length > 0 && Boolean(falReferenceVideo);
    let genjutsuDuration: number | null = null;
    if (isGenjutsu) {
      if (!genjutsuHasInputs) {
        return NextResponse.json(
          { error: 'A character image and a source video are required for Genjutsu' },
          { status: 400 },
        );
      }
      try {
        const rawDuration =
          sourceDurationSeconds != null && Number.isFinite(sourceDurationSeconds)
            ? sourceDurationSeconds
            : typeof otherParams.duration === 'number'
              ? otherParams.duration
              : typeof otherParams.duration === 'string'
                ? Number(otherParams.duration)
                : Number.NaN;
        genjutsuDuration = resolveGenjutsuDuration(rawDuration);
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'Invalid Genjutsu video' },
          { status: 400 },
        );
      }
      otherParams.duration = genjutsuDuration;
      otherParams.aspect_ratio = 'adaptive';
      otherParams.resolution = '720p';
      otherParams.generate_audio = false;
      otherParams.enable_prompt_expansion = false;
    }

    const allowsPromptlessRequest =
      hasMotionCopyInputs ||
      genjutsuHasInputs ||
      (isHappyHorse && hasHappyHorseStartImage && !hasFalMultimodalReferenceInputs);

    if (isMotionCopy && !hasMotionCopyInputs) {
      return NextResponse.json(
        { error: 'Image and video are required for motion copy' },
        { status: 400 }
      );
    }

    if (normalizedModel === 'xai/grok-imagine-video-1.5') {
      const startImage =
        (typeof image === 'string' && image.length > 0 ? image : null) ??
        (typeof first_frame_image === 'string' && first_frame_image.length > 0
          ? first_frame_image
          : null);
      if (!startImage) {
        return NextResponse.json(
          { error: 'Input image is required for Grok Imagine Video 1.5' },
          { status: 400 }
        );
      }
    }
    if (!allowsPromptlessRequest && (!prompt || typeof prompt !== 'string')) {
      return NextResponse.json(
        { error: 'Prompt is required' },
        { status: 400 }
      );
    }

    const { data: modelData, error: modelError } = await supabase
        .from('models')
        .select('model_cost, model_cost_per_second, provider, pricing_config')
        .eq('identifier', catalogModelIdentifier)
        .eq('type', 'video')
        .eq('is_active', true)
        .single();

    if (modelError || !modelData) {
      return NextResponse.json(
        { error: `Model "${catalogModelIdentifier}" not found or is inactive` },
        { status: 400 }
      );
    }

    const faceLockMode = parseFaceLockMode(otherParams.face_lock);
    const faceLockCustomImageUrl =
      typeof body.face_lock_image_url === 'string'
        ? body.face_lock_image_url
        : typeof otherParams.face_lock_image_url === 'string'
          ? otherParams.face_lock_image_url
          : null;
    const motionCopyUsesFalFaceLock =
      isMotionCopy && hasMotionCopyInputs && shouldRouteMotionCopyToFal(faceLockMode);

    const pricingQuote = resolveVideoPricingQuote({
      modelIdentifier: catalogModelIdentifier,
      modelCost: modelData.model_cost,
      modelCostPerSecond: modelData.model_cost_per_second,
      pricingConfig: modelData.pricing_config,
      duration: otherParams.duration,
      resolution: typeof otherParams.resolution === 'string' ? otherParams.resolution : null,
      draft: typeof otherParams.draft === 'boolean' ? otherParams.draft : null,
      mode: typeof otherParams.mode === 'string' ? otherParams.mode : null,
      generateAudio:
        typeof otherParams.generate_audio === 'boolean' ? otherParams.generate_audio : null,
      characterOrientation:
        typeof otherParams.character_orientation === 'string'
          ? otherParams.character_orientation
          : null,
      faceLock: faceLockMode,
      hasInputVideo,
      hasReferenceVideo,
      sourceDurationSeconds,
    });
    const quotedCredits = pricingQuote.quotedCredits;
    const hasCredits = await checkUserHasCredits(user.id, quotedCredits, supabase);
    if (!hasCredits) {
      return NextResponse.json(
        { error: `Insufficient credits. Video generation requires ${quotedCredits} credits.` },
        { status: 402 }
      );
    }

    const modelProvider = typeof modelData.provider === 'string' ? modelData.provider : null;

    if (motionCopyUsesFalFaceLock) {
      const characterOrientation =
        typeof otherParams.character_orientation === 'string'
          ? otherParams.character_orientation
          : 'video';

      if (characterOrientation !== 'video') {
        return NextResponse.json(
          { error: 'Face lock requires video orientation.' },
          { status: 400 },
        );
      }

      const faceImageUrl = resolveFaceLockImageUrl({
        faceLock: faceLockMode,
        referenceImageUrl: typeof motionCopyImage === 'string' ? motionCopyImage : null,
        customFaceImageUrl: faceLockCustomImageUrl,
      });

      if (!faceImageUrl) {
        return NextResponse.json(
          { error: 'Face lock requires a face reference image.' },
          { status: 400 },
        );
      }

      let falMotionRequest: ReturnType<typeof buildFalKlingMotionControlRequest>
      try {
        falMotionRequest = buildFalKlingMotionControlRequest({
          characterImageUrl: String(motionCopyImage),
          motionVideoUrl: String(motionCopyVideo),
          faceImageUrl,
          prompt: typeof prompt === 'string' ? prompt : '',
          keepOriginalSound:
            typeof otherParams.keep_original_sound === 'boolean'
              ? otherParams.keep_original_sound
              : null,
          mode: typeof otherParams.mode === 'string' ? otherParams.mode : null,
        });
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'Invalid face lock request' },
          { status: 400 },
        );
      }

      const referenceImageStoragePaths = collectStoragePaths([
        motionCopyImage,
        faceLockCustomImageUrl,
      ]);
      const referenceVideoStoragePaths = collectStoragePaths([motionCopyVideo]);

      const { requestId, endpointId: falEndpoint } = await submitFalVideoQueue(
        falMotionRequest.endpointId,
        falMotionRequest.input,
      );

      const { data: pendingGeneration, error: insertError } = await supabase
        .from('generations')
        .insert({
          user_id: user.id,
          prompt: typeof prompt === 'string' ? prompt : null,
          supabase_storage_path: null,
          reference_images_supabase_storage_path:
            referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
          reference_videos_supabase_storage_path:
            referenceVideoStoragePaths.length > 0 ? referenceVideoStoragePaths : null,
          model: storedModelIdentifier,
          type: 'video',
          is_public: true,
          tool: typeof body.tool === 'string' ? body.tool : null,
          status: 'pending',
          replicate_prediction_id: requestId,
          fal_request_id: requestId,
          fal_endpoint_id: falEndpoint,
          quoted_credits: quotedCredits,
          predicted_duration_seconds: pricingQuote.predictedDurationSeconds,
          character_asset_id: characterAssetId,
          ...studioBoardFieldsForIndex(studioBoardFields, 0),
        })
        .select('id')
        .single();

      if (insertError || !pendingGeneration) {
        console.error(
          '[generate-video-any-model] Failed to insert pending Fal motion-copy generation:',
          insertError,
        );
        throw new Error('Failed to create pending generation');
      }

      return NextResponse.json(
        {
          generationId: pendingGeneration.id,
          predictionId: requestId,
          status: 'pending',
          creditsQuoted: quotedCredits,
        },
        { status: 202 },
      );
    }

    if (
      (modelProvider === 'fal' && isSupportedFalVideoModel(catalogModelIdentifier)) ||
      seedance25UsesFal
    ) {
      const referenceImageStoragePaths = collectStoragePaths([
        image,
        first_frame_image,
        last_frame,
        body.last_frame_image,
        body.reference_images,
      ]);
      const referenceVideoStoragePaths = collectStoragePaths([
        body.reference_video,
        body.reference_videos,
        body.video,
        body.videoPublicUrl,
      ]);
      let falRequest: ReturnType<typeof buildFalVideoRequest>
      let generationPrompt = typeof prompt === 'string' ? prompt : null
      try {
        if (isGenjutsu) {
          const edit = generationPrompt ?? ''
          const draft = buildGenjutsuPrompt(falMultimodalReferenceImages.length, edit)
          generationPrompt = edit.trim()
            ? await enhanceGenjutsuPrompt(draft, edit)
            : draft
          falRequest = buildGenjutsuFalRequest({
            durationSeconds: genjutsuDuration ?? 5,
            prompt: generationPrompt,
            referenceImageUrls: falMultimodalReferenceImages,
            referenceVideoUrl: falReferenceVideo ?? '',
          })
        } else falRequest = buildFalVideoRequest({
        aspectRatio:
          typeof otherParams.aspect_ratio === 'string' ? otherParams.aspect_ratio : null,
        duration:
          typeof otherParams.duration === 'number' || typeof otherParams.duration === 'string'
            ? otherParams.duration
            : null,
        enablePromptExpansion:
          typeof otherParams.enable_prompt_expansion === 'boolean'
            ? otherParams.enable_prompt_expansion
            : null,
        enableSafetyChecker: false,
        endImageUrl: falEndImageUrl,
        generateAudio:
          typeof otherParams.generate_audio === 'boolean' ? otherParams.generate_audio : null,
        imageUrl:
          typeof image === 'string'
            ? image
            : typeof first_frame_image === 'string'
              ? first_frame_image
              : null,
        modelIdentifier: catalogModelIdentifier,
        prompt: typeof prompt === 'string' ? prompt : null,
        referenceAudioUrls: useFalReferenceBundle ? falReferenceAudios : [],
        referenceImageUrls: useFalReferenceBundle || wanAcceptsReferenceVideo ? falMultimodalReferenceImages : [],
        referenceVideoUrls: useFalReferenceBundle || wanAcceptsReferenceVideo ? falReferenceVideos : [],
        resolution:
          typeof otherParams.resolution === 'string' ? otherParams.resolution : null,
        seed:
          otherParams.seed !== null && otherParams.seed !== undefined
            ? (otherParams.seed as number | string)
            : null,
        videoUrl: useFalReferenceBundle || wanAcceptsReferenceVideo ? falReferenceVideo : null,
        })
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'Invalid Fal video request' },
          { status: 400 },
        )
      }
      const { requestId, endpointId: falEndpoint } = await submitFalVideoQueue(
        falRequest.endpointId,
        falRequest.input,
      );

      const { data: pendingGeneration, error: insertError } = await supabase
        .from('generations')
        .insert({
          user_id: user.id,
          prompt: generationPrompt,
          supabase_storage_path: null,
          reference_images_supabase_storage_path:
            referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
          reference_videos_supabase_storage_path:
            referenceVideoStoragePaths.length > 0 ? referenceVideoStoragePaths : null,
          model: storedModelIdentifier,
          type: 'video',
          is_public: true,
          tool: typeof body.tool === 'string' ? body.tool : null,
          status: 'pending',
          replicate_prediction_id: requestId,
          fal_request_id: requestId,
          fal_endpoint_id: falEndpoint,
          quoted_credits: quotedCredits,
          predicted_duration_seconds: pricingQuote.predictedDurationSeconds,
          character_asset_id: characterAssetId,
          ...studioBoardFieldsForIndex(studioBoardFields, 0),
        })
        .select('id')
        .single();

      if (insertError || !pendingGeneration) {
        console.error('[generate-video-test] Failed to insert pending Fal generation:', insertError);
        throw new Error('Failed to create pending generation');
      }

      return NextResponse.json(
        {
          status: 'pending',
          predictionId: requestId,
          generationId: pendingGeneration.id,
          creditsQuoted: quotedCredits,
          message: `Video generation started. Poll GET /api/generate-video/status?predictionId=${requestId}`,
        },
        { status: 202 },
      );
    }

    if (
      modelProvider === 'wavespeed' &&
      (catalogModelIdentifier === 'alibaba/wan-3.0' ||
        catalogModelIdentifier === 'minimax/h3-highspeed')
    ) {
      let waveSpeedRequest: { endpoint: string; input: Record<string, unknown> }
      try {
        waveSpeedRequest = catalogModelIdentifier === 'minimax/h3-highspeed'
          ? buildH3HighspeedWaveSpeedRequest({
              aspectRatio:
                typeof otherParams.aspect_ratio === 'string' ? otherParams.aspect_ratio : null,
              duration:
                typeof otherParams.duration === 'number' || typeof otherParams.duration === 'string'
                  ? otherParams.duration
                  : null,
              endImageUrl: falEndImageUrl,
              imageUrl:
                typeof image === 'string'
                  ? image
                  : typeof first_frame_image === 'string'
                    ? first_frame_image
                    : null,
              prompt: typeof prompt === 'string' ? prompt : null,
              referenceAudioUrls: falReferenceAudios,
              referenceImageUrls: falMultimodalReferenceImages,
              referenceVideoUrls: falReferenceVideos,
              videoUrl: falReferenceVideo,
            })
          : buildWan30WaveSpeedRequest({
          aspectRatio:
            typeof otherParams.aspect_ratio === 'string' ? otherParams.aspect_ratio : null,
          duration:
            typeof otherParams.duration === 'number' || typeof otherParams.duration === 'string'
              ? otherParams.duration
              : null,
          enablePromptExpansion:
            typeof otherParams.enable_prompt_expansion === 'boolean'
              ? otherParams.enable_prompt_expansion
              : null,
          endImageUrl: falEndImageUrl,
          generateAudio:
            typeof otherParams.generate_audio === 'boolean' ? otherParams.generate_audio : null,
          imageUrl:
            typeof image === 'string'
              ? image
              : typeof first_frame_image === 'string'
                ? first_frame_image
                : null,
          prompt: typeof prompt === 'string' ? prompt : null,
          referenceAudioUrls: falReferenceAudios,
          referenceImageUrls: falMultimodalReferenceImages,
          referenceVideoUrls: falReferenceVideos,
          resolution:
            typeof otherParams.resolution === 'string' ? otherParams.resolution : null,
          seed:
            otherParams.seed !== null && otherParams.seed !== undefined
              ? (otherParams.seed as number | string)
              : null,
          videoUrl: falReferenceVideo,
        })
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'Invalid WaveSpeed video request' },
          { status: 400 },
        )
      }

      let requestId: string
      try {
        requestId = await submitWaveSpeedPrediction(waveSpeedRequest.endpoint, waveSpeedRequest.input)
      } catch (error) {
        console.error('[generate-video-test] WaveSpeed submit failed:', error)
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'WaveSpeed submit failed' },
          { status: 502 },
        )
      }

      const referenceImageStoragePaths = collectStoragePaths([
        image,
        first_frame_image,
        last_frame,
        body.last_frame_image,
        body.reference_images,
      ])
      const referenceVideoStoragePaths = collectStoragePaths([
        body.reference_video,
        body.reference_videos,
        body.video,
        body.videoPublicUrl,
      ])
      const { data: pendingGeneration, error: insertError } = await supabase
        .from('generations')
        .insert({
          user_id: user.id,
          prompt: typeof prompt === 'string' ? prompt : null,
          supabase_storage_path: null,
          reference_images_supabase_storage_path:
            referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
          reference_videos_supabase_storage_path:
            referenceVideoStoragePaths.length > 0 ? referenceVideoStoragePaths : null,
          model: storedModelIdentifier,
          type: 'video',
          is_public: true,
          tool: typeof body.tool === 'string' ? body.tool : null,
          status: 'pending',
          replicate_prediction_id: requestId,
          fal_request_id: requestId,
          fal_endpoint_id: wavespeedStoredEndpoint(waveSpeedRequest.endpoint),
          quoted_credits: quotedCredits,
          predicted_duration_seconds: pricingQuote.predictedDurationSeconds,
          character_asset_id: characterAssetId,
          ...studioBoardFieldsForIndex(studioBoardFields, 0),
        })
        .select('id')
        .single()

      if (insertError || !pendingGeneration) {
        console.error('[generate-video-test] Failed to insert pending WaveSpeed generation:', insertError)
        throw new Error('Failed to create pending generation')
      }

      return NextResponse.json(
        {
          status: 'pending',
          predictionId: requestId,
          generationId: pendingGeneration.id,
          creditsQuoted: quotedCredits,
          message: `Video generation started. Poll GET /api/generate-video/status?predictionId=${requestId}`,
        },
        { status: 202 },
      )
    }

    if (modelProvider === 'fal') {
      return NextResponse.json(
        { error: `Unsupported Fal video model: ${catalogModelIdentifier}` },
        { status: 400 },
      );
    }

    if (!process.env.REPLICATE_API_TOKEN) {
      console.error('[generate-video-test] REPLICATE_API_TOKEN not set');
      return NextResponse.json(
        { error: 'REPLICATE_API_TOKEN environment variable is not set' },
        { status: 500 }
      );
    }

    // Initialize Replicate client
    console.log('[generate-video-test] Initializing Replicate client...');
    const replicate = new Replicate({
      auth: process.env.REPLICATE_API_TOKEN,
    });

    // Build input based on model (motion copy allows empty prompt)
    const effectivePrompt = hasMotionCopyInputs ? (prompt ?? '') : prompt;
    let replicateInput: Record<string, unknown> = {
      prompt: typeof effectivePrompt === 'string' ? effectivePrompt : '',
    };

    let replicateApiModel: string = normalizedModel;

    // Add model-specific parameters
    switch (normalizedModel) {
      case 'minimax/hailuo-2.3-fast':
        if (first_frame_image) replicateInput.first_frame_image = first_frame_image;
        if (otherParams.duration) replicateInput.duration = otherParams.duration;
        if (otherParams.resolution) replicateInput.resolution = otherParams.resolution;
        if (otherParams.prompt_optimizer !== undefined) replicateInput.prompt_optimizer = otherParams.prompt_optimizer;
        break;

      case 'google/veo-3.1-fast':
        if (image) replicateInput.image = image;
        if (last_frame) replicateInput.last_frame = last_frame;
        if (negative_prompt) replicateInput.negative_prompt = negative_prompt;
        if (otherParams.seed !== null && otherParams.seed !== undefined) replicateInput.seed = otherParams.seed;
        if (otherParams.duration) replicateInput.duration = otherParams.duration;
        if (otherParams.resolution) replicateInput.resolution = otherParams.resolution;
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.generate_audio !== undefined) replicateInput.generate_audio = otherParams.generate_audio;
        break;

      case 'kwaivgi/kling-v2.6':
        if (otherParams.start_image) replicateInput.start_image = otherParams.start_image;
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.duration) replicateInput.duration = otherParams.duration;
        if (otherParams.generate_audio !== undefined) replicateInput.generate_audio = otherParams.generate_audio;
        if (otherParams.negative_prompt) replicateInput.negative_prompt = otherParams.negative_prompt;
        break;

      case 'kwaivgi/kling-v2.5-turbo-pro': {
        const startImage = otherParams.start_image ?? first_frame_image ?? image;
        const endImage = otherParams.end_image ?? last_frame;
        if (startImage) replicateInput.start_image = startImage;
        if (endImage) replicateInput.end_image = endImage;
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.duration != null && otherParams.duration !== undefined) {
          replicateInput.duration = Number(otherParams.duration);
        }
        if (negative_prompt) replicateInput.negative_prompt = negative_prompt;
        if (otherParams.negative_prompt) replicateInput.negative_prompt = otherParams.negative_prompt;
        if (otherParams.guidance_scale != null && otherParams.guidance_scale !== undefined) {
          replicateInput.guidance_scale = Number(otherParams.guidance_scale);
        }
        break;
      }

      case 'kwaivgi/kling-v2.6-motion-control':
      case 'kwaivgi/kling-v3-motion-control':
        if (motionCopyImage) replicateInput.image = motionCopyImage;
        if (motionCopyVideo) replicateInput.video = motionCopyVideo;
        if (otherParams.mode) replicateInput.mode = otherParams.mode;
        if (otherParams.keep_original_sound !== undefined) replicateInput.keep_original_sound = otherParams.keep_original_sound;
        replicateInput.character_orientation = otherParams.character_orientation ?? 'video';
        break;

      case 'veed/fabric-1.0':
        if (otherParams.resolution) replicateInput.resolution = otherParams.resolution;
        break;

      case 'xai/grok-imagine-video':
        if (image) replicateInput.image = image;
        if (otherParams.video) replicateInput.video = otherParams.video;
        if (otherParams.duration) replicateInput.duration = otherParams.duration;
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.resolution) replicateInput.resolution = otherParams.resolution;
        break;

      case 'xai/grok-imagine-video-1.5': {
        const startImage = image || first_frame_image;
        if (startImage) replicateInput.image = startImage;
        if (otherParams.duration != null && otherParams.duration !== undefined) {
          replicateInput.duration = Number(otherParams.duration);
        }
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.resolution) replicateInput.resolution = otherParams.resolution;
        break;
      }

      case 'kwaivgi/kling-v3-video': {
        const startImage = otherParams.start_image ?? first_frame_image;
        const endImage = otherParams.end_image ?? last_frame;
        if (startImage) replicateInput.start_image = startImage;
        if (endImage) replicateInput.end_image = endImage;
        if (otherParams.mode) replicateInput.mode = otherParams.mode;
        if (otherParams.duration != null && otherParams.duration !== undefined) replicateInput.duration = Number(otherParams.duration);
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.generate_audio !== undefined) replicateInput.generate_audio = otherParams.generate_audio;
        if (negative_prompt) replicateInput.negative_prompt = negative_prompt;
        if (otherParams.negative_prompt) replicateInput.negative_prompt = otherParams.negative_prompt;
        if (otherParams.multi_prompt) {
          const multiPrompt = typeof otherParams.multi_prompt === 'string'
            ? otherParams.multi_prompt
            : JSON.stringify(otherParams.multi_prompt);
          replicateInput.multi_prompt = multiPrompt;
        }
        break;
      }

      case 'kwaivgi/kling-v3-omni-video': {
        const startImage = otherParams.start_image ?? first_frame_image;
        const endImage = otherParams.end_image ?? last_frame;
        if (startImage) replicateInput.start_image = startImage;
        if (endImage) replicateInput.end_image = endImage;
        if (Array.isArray(body.reference_images) && body.reference_images.length > 0) {
          replicateInput.reference_images = body.reference_images;
        }
        if (otherParams.reference_video) replicateInput.reference_video = otherParams.reference_video;
        if (body.reference_video) replicateInput.reference_video = body.reference_video;
        if (otherParams.video_reference_type) replicateInput.video_reference_type = otherParams.video_reference_type;
        if (otherParams.mode) replicateInput.mode = otherParams.mode;
        if (otherParams.duration != null && otherParams.duration !== undefined) replicateInput.duration = Number(otherParams.duration);
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.generate_audio !== undefined) replicateInput.generate_audio = otherParams.generate_audio;
        if (otherParams.keep_original_sound !== undefined) replicateInput.keep_original_sound = otherParams.keep_original_sound;
        if (negative_prompt) replicateInput.negative_prompt = negative_prompt;
        if (otherParams.negative_prompt) replicateInput.negative_prompt = otherParams.negative_prompt;
        if (otherParams.multi_prompt) {
          const multiPrompt = typeof otherParams.multi_prompt === 'string'
            ? otherParams.multi_prompt
            : JSON.stringify(otherParams.multi_prompt);
          replicateInput.multi_prompt = multiPrompt;
        }
        break;
      }

      case 'bytedance/seedance-2.0':
      case 'bytedance/seedance-2.0-mini':
      case 'bytedance/seedance-2.5': {
        const refVideosRaw = [
          ...(Array.isArray(body.reference_videos) ? body.reference_videos : []),
          body.video,
          otherParams.video,
          otherParams.reference_video,
        ].filter((v): v is string => typeof v === 'string' && v.length > 0);
        const refVideos = [...new Set(refVideosRaw)];

        let refImages = [...(Array.isArray(body.reference_images) ? body.reference_images : [])].filter(
          (v): v is string => typeof v === 'string' && v.length > 0,
        );

        const startImg =
          image ||
          first_frame_image ||
          otherParams.image ||
          otherParams.start_image;
        const endImg =
          body.last_frame_image ||
          last_frame ||
          otherParams.last_frame_image ||
          otherParams.end_image;

        const refMode = refVideos.length > 0 || refImages.length > 0;
        if (refMode) {
          if (typeof startImg === 'string' && startImg && !refImages.includes(startImg)) {
            refImages = [startImg, ...refImages];
          }
          if (refImages.length > 0) replicateInput.reference_images = refImages;
          if (refVideos.length > 0) replicateInput.reference_videos = refVideos;
        } else {
          if (typeof startImg === 'string' && startImg) replicateInput.image = startImg;
          if (typeof endImg === 'string' && endImg) replicateInput.last_frame_image = endImg;
        }

        if (otherParams.duration != null && otherParams.duration !== undefined) {
          replicateInput.duration = Number(otherParams.duration);
        }
        if (otherParams.resolution) replicateInput.resolution = otherParams.resolution;
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.generate_audio !== undefined) replicateInput.generate_audio = otherParams.generate_audio;
        if (otherParams.seed !== null && otherParams.seed !== undefined) replicateInput.seed = otherParams.seed;

        const refAudiosRaw = [
          ...(Array.isArray(body.reference_audios) ? body.reference_audios : []),
          ...(Array.isArray(otherParams.reference_audios) ? otherParams.reference_audios : []),
        ].filter((u): u is string => typeof u === 'string' && u.length > 0);
        const refAudios = [...new Set(refAudiosRaw)];
        if (refAudios.length > 0) replicateInput.reference_audios = refAudios;

        const ra = replicateInput.reference_audios;
        if (Array.isArray(ra) && ra.length > 0) {
          const hasVisualAnchor =
            (Array.isArray(replicateInput.reference_images) && replicateInput.reference_images.length > 0) ||
            (Array.isArray(replicateInput.reference_videos) && replicateInput.reference_videos.length > 0) ||
            typeof replicateInput.image === 'string';
          if (!hasVisualAnchor) {
            return NextResponse.json(
              {
                error:
                  'Seedance reference audio requires at least one reference image, reference video, or first-frame image.',
              },
              { status: 400 },
            );
          }
        }
        break;
      }

      case 'prunaai/p-video':
      case 'prunaai/p-video-2':
        if (image) replicateInput.image = image;
        if (typeof otherParams.audio === 'string' && otherParams.audio.length > 0) {
          const audioConfig = getVideoReferenceAudioConfig(normalizedModel);
          if (audioConfig && !isSupportedVideoReferenceAudioUrl(normalizedModel, otherParams.audio)) {
            return NextResponse.json(
              { error: audioConfig.validationMessage },
              { status: 400 },
            );
          }
          replicateInput.audio = otherParams.audio;
        }
        if (typeof body.last_frame_image === 'string' && body.last_frame_image.length > 0) {
          replicateInput.last_frame_image = body.last_frame_image;
        } else if (typeof last_frame === 'string' && last_frame.length > 0) {
          replicateInput.last_frame_image = last_frame;
        } else if (
          typeof otherParams.last_frame_image === 'string' &&
          otherParams.last_frame_image.length > 0
        ) {
          replicateInput.last_frame_image = otherParams.last_frame_image;
        }
        if (otherParams.duration != null && otherParams.duration !== undefined) {
          replicateInput.duration = Number(otherParams.duration);
        }
        if (otherParams.aspect_ratio) replicateInput.aspect_ratio = otherParams.aspect_ratio;
        if (otherParams.resolution) replicateInput.resolution = otherParams.resolution;
        replicateInput.fps = otherParams.fps === 48 ? 48 : 24;
        if (typeof otherParams.draft === 'boolean') replicateInput.draft = otherParams.draft;
        replicateInput.prompt_upsampling = true;
        replicateInput.save_audio =
          typeof otherParams.save_audio === 'boolean' ? otherParams.save_audio : true;
        break;

      case 'minimax/h3-highspeed':
      case 'minimax/h3-lite':
        replicateInput = buildMinimaxH3ReplicateInput(normalizedModel, {
          prompt: effectivePrompt,
          image,
          first_frame_image,
          last_frame,
          otherParams: otherParams as Record<string, unknown>,
        });
        break;

      case 'wan-video/wan-2.7': {
        const audioRaw = typeof body.audio === 'string' ? body.audio : undefined;
        const resolved = resolveWan27Replicate(
          {
            prompt: effectivePrompt,
            image,
            first_frame_image,
            last_frame,
            negative_prompt,
            audio: audioRaw,
          },
          otherParams as Record<string, unknown>,
        );
        replicateInput = resolved.replicateInput;
        replicateApiModel = resolved.replicateModel;
        break;
      }

      default:
        return NextResponse.json(
          { error: `Unsupported model: ${normalizedModel}` },
          { status: 400 }
        );
    }
    applyMinimalReplicateVideoModeration(normalizedModel, replicateInput);

    console.log('[generate-video-test] Replicate input:', {
      model: normalizedModel,
      replicateApiModel,
      inputKeys: Object.keys(replicateInput),
    });

    const referenceImageStoragePaths = collectStoragePaths([
      replicateInput.image,
      replicateInput.first_frame,
      replicateInput.first_frame_image,
      replicateInput.start_image,
      replicateInput.last_frame,
      replicateInput.last_frame_image,
      replicateInput.end_image,
      replicateInput.reference_images,
      replicateInput.reference_image_urls,
      replicateInput.reference_audio_urls,
      replicateInput.audio,
    ]);
    const referenceVideoStoragePaths = collectStoragePaths([
      replicateInput.video,
      replicateInput.reference_video,
      replicateInput.reference_videos,
      replicateInput.reference_video_urls,
    ]);

    const webhookBase = process.env.REPLICATE_WEBHOOK_BASE_URL?.replace(/\/$/, '');
    if (webhookBase) {
      const webhookUrl = `${webhookBase}/api/webhooks/replicate`;
      const replicateModelMatch = replicateApiModel.match(/^([^/]+\/[^:]+):(.+)$/);
      const prediction = await replicate.predictions.create(
        replicateModelMatch
          ? {
              version: replicateModelMatch[2],
              input: replicateInput,
              webhook: webhookUrl,
              webhook_events_filter: ['completed'],
            }
          : {
              model: replicateApiModel as `${string}/${string}`,
              input: replicateInput,
              webhook: webhookUrl,
              webhook_events_filter: ['completed'],
            }
      );

      const { data: pendingGeneration, error: insertError } = await supabase
        .from('generations')
        .insert({
          user_id: user.id,
          prompt: typeof effectivePrompt === 'string' ? effectivePrompt : null,
          supabase_storage_path: null,
          reference_images_supabase_storage_path:
            referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
          reference_videos_supabase_storage_path:
            referenceVideoStoragePaths.length > 0 ? referenceVideoStoragePaths : null,
          model: normalizedModel,
          type: 'video',
          is_public: true,
          tool: typeof body.tool === 'string' ? body.tool : null,
          status: 'pending',
          replicate_prediction_id: prediction.id,
          quoted_credits: quotedCredits,
          predicted_duration_seconds: pricingQuote.predictedDurationSeconds,
          character_asset_id: characterAssetId,
          ...studioBoardFieldsForIndex(studioBoardFields, 0),
        })
        .select('id')
        .single();

      if (insertError || !pendingGeneration) {
        console.error('[generate-video-test] Failed to insert pending generation:', insertError);
        throw new Error('Failed to create pending generation');
      }

      return NextResponse.json(
        {
          status: 'pending',
          predictionId: prediction.id,
          generationId: pendingGeneration.id,
          creditsQuoted: quotedCredits,
          message: `Video generation started. Poll GET /api/generate-video/status?predictionId=${prediction.id}`,
        },
        { status: 202 }
      );
    }

    // Call Replicate API
    const generationStartTime = Date.now();
    const output = await replicate.run(replicateApiModel as `${string}/${string}`, {
      input: replicateInput,
    });
    const generationTime = Date.now() - generationStartTime;
    console.log('[generate-video-test] ✓ Video generation completed in', generationTime, 'ms');

    // Extract video URL from output
    let generatedVideoUrl: string;
    if (typeof output === 'string') {
      generatedVideoUrl = output;
    } else if (output && typeof output === 'object') {
      const outputObj = output as { url?: string | (() => string) };
      if ('url' in outputObj && typeof outputObj.url === 'function') {
        generatedVideoUrl = outputObj.url();
      } else if ('url' in outputObj && typeof outputObj.url === 'string') {
        generatedVideoUrl = outputObj.url;
      } else if (Array.isArray(output) && output.length > 0) {
        generatedVideoUrl = typeof output[0] === 'string' ? output[0] : String(output[0]);
      } else {
        console.error('[generate-video-test] Unexpected output format:', output);
        return NextResponse.json(
          { error: 'Unexpected output format from Replicate' },
          { status: 500 }
        );
      }
    } else {
      console.error('[generate-video-test] Unexpected output format:', output);
      return NextResponse.json(
        { error: 'Unexpected output format from Replicate' },
        { status: 500 }
      );
    }

    console.log('[generate-video-test] Generated video URL (Replicate):', generatedVideoUrl);

    // Persist to Supabase, Replicate delivery URLs expire; canvas save/load needs a stable URL (same as generate-image / generate-video).
    console.log('[generate-video-test] Downloading generated video from Replicate...');
    const downloadStartTime = Date.now();
    const videoResponse = await fetch(generatedVideoUrl);

    if (!videoResponse.ok) {
      console.error(
        '[generate-video-test] Failed to download video:',
        videoResponse.status,
        videoResponse.statusText
      );
      return NextResponse.json(
        { error: 'Failed to download generated video from Replicate' },
        { status: 500 }
      );
    }

    const videoBlob = await videoResponse.blob();
    const videoArrayBuffer = await videoBlob.arrayBuffer();
    const videoBuffer = Buffer.from(videoArrayBuffer);
    const downloadTime = Date.now() - downloadStartTime;
    console.log(
      '[generate-video-test] ✓ Video downloaded in',
      downloadTime,
      'ms, size:',
      videoBuffer.length,
      'bytes'
    );

    const contentType =
      videoBlob.type && videoBlob.type.startsWith('video/')
        ? videoBlob.type
        : videoResponse.headers.get('content-type')?.split(';')[0]?.trim() || 'video/mp4';
    const ext =
      contentType.includes('webm') ? 'webm' : contentType.includes('quicktime') ? 'mov' : 'mp4';

    console.log('[generate-video-test] Uploading generated video to Supabase...');
    const uploadStartTime = Date.now();
    const timestamp = Date.now();
    const randomStr = Math.random().toString(36).substring(7);
    const generatedVideoFilename = `${timestamp}-${randomStr}.${ext}`;
    const generatedVideoStoragePath = `${user.id}/video-generations/${generatedVideoFilename}`;

    const { error: generatedVideoUploadError } = await supabase.storage
      .from('public-bucket')
      .upload(generatedVideoStoragePath, videoBuffer, {
        contentType,
        upsert: false,
      });

    if (generatedVideoUploadError) {
      console.error('[generate-video-test] Error uploading generated video:', generatedVideoUploadError);
      return NextResponse.json(
        {
          error: 'Failed to upload generated video',
          message: generatedVideoUploadError.message,
        },
        { status: 500 }
      );
    }

    const { data: generatedVideoUrlData } = supabase.storage
      .from('public-bucket')
      .getPublicUrl(generatedVideoStoragePath);

    const finalVideoUrl = generatedVideoUrlData.publicUrl;
    const uploadTime = Date.now() - uploadStartTime;
    console.log('[generate-video-test] ✓ Generated video uploaded in', uploadTime, 'ms');
    console.log('[generate-video-test] Final video URL:', finalVideoUrl);

    const saveGenerationToDatabase = async () => {
      try {
        const tool = typeof body.tool === 'string' ? body.tool : null;
        const generationData = {
          user_id: user.id,
          prompt: typeof prompt === 'string' ? prompt : null,
          supabase_storage_path: generatedVideoStoragePath,
          reference_images_supabase_storage_path: null,
          reference_videos_supabase_storage_path: null,
          model: normalizedModel,
          type: 'video' as const,
          is_public: true,
          tool,
          quoted_credits: quotedCredits,
          predicted_duration_seconds: pricingQuote.predictedDurationSeconds,
          ...studioBoardFieldsForIndex(studioBoardFields, 0),
        };

        const { data: savedData, error: saveError } = await supabase
          .from('generations')
          .insert(generationData)
          .select('id')
          .single();

        if (saveError) {
          console.error('[generate-video-test] Error saving generation to database:', saveError);
          return null;
        }

        return savedData ?? null;
      } catch (e) {
        console.error('[generate-video-test] Exception saving generation to database:', e);
      }
      return null;
    };

    const savedGeneration = await saveGenerationToDatabase();

    // Deduct credits after successful upload (aligned with image route: charge only when we have a durable asset).
    const chargedCredits = await deductUserCreditsUpTo(user.id, quotedCredits, supabase);
    console.log('[generate-video-test] ✓ Credits deducted:', chargedCredits);

    const totalTime = Date.now() - requestStartTime;
    console.log('[generate-video-test] ✓ Request completed in', totalTime, 'ms');

    return NextResponse.json({
      video: {
        url: finalVideoUrl,
        mimeType: contentType,
      },
      videoUrl: finalVideoUrl,
      model: normalizedModel,
      generationId: savedGeneration?.id ?? null,
      creditsQuoted: quotedCredits,
      creditsUsed: chargedCredits,
    });

  } catch (err) {
    console.error('[generate-video-test] Error:', err);
    await recordGenerationFailure({
      error: err,
      stage: 'submit',
      model: failureContext.model,
      userId: failureContext.userId,
      generationType: 'video',
      metadata: { route: 'generate-video-any-model' },
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to generate video' },
      { status: 500 }
    );
  }
}
