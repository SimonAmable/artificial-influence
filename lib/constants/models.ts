/**
 * Hard-coded model constants extracted from supabase-models-setup.sql
 * These define all available image, video, and audio generation models
 */

import type {
  ModelType,
  Model,
  ParameterDefinition,
} from '../types/models';
import { LATEST_IMAGE_MODELS, LATEST_VIDEO_MODELS } from './latest-media-models';

// ============================================================================
// MODEL IDENTIFIERS
// ============================================================================

export const MODEL_IDENTIFIERS = {
  // Image Models
  GOOGLE_NANO_BANANA: 'google/nano-banana',
  GOOGLE_NANO_BANANA_PRO: 'google/nano-banana-pro',
  GOOGLE_NANO_BANANA_2: 'google/nano-banana-2',
  OPENAI_GPT_IMAGE_1_5: 'openai/gpt-image-1.5',
  OPENAI_GPT_IMAGE_2: 'openai/gpt-image-2',
  OPENAI_GPT_IMAGE_25_FLARE: 'openai/gpt-image-2.5/flare',
  OPENAI_GPT_IMAGE_25_SUNBURST: 'openai/gpt-image-2.5/sunburst',
  OPENAI_GPT_IMAGE_26_FLARE: 'openai/gpt-image-2.6/flare',
  OPENAI_GPT_IMAGE_26_SUNBURST: 'openai/gpt-image-2.6/sunburst',
  BYTEDANCE_SEEDREAM_4_5: 'bytedance/seedream-4.5',
  BYTEDANCE_SEEDREAM_5_LITE: 'bytedance/seedream-5-lite',
  BYTEDANCE_SEEDREAM_5_PRO: 'bytedance/seedream-5-pro',
  BYTEDANCE_SEEDREAM_5_FLASH: 'bytedance/seedream-5-flash',
  FLUX_3: 'blackforestlabs/flux-3',
  FLUX_3_KLEIN: 'blackforestlabs/flux-3/klein',
  NANO_BANANA_2_1: 'google/nano-banana-2.1',
  PRUNAAI_Z_IMAGE_TURBO: 'prunaai/z-image-turbo',
  PRUNAAI_FLUX_KONTEXT_FAST: 'prunaai/flux-kontext-fast',
  XAI_GROK_IMAGINE: 'xai/grok-imagine-image',
  XAI_GROK_IMAGINE_IMAGE_2: 'xai/grok-imagine-image-2.0',
  XAI_GROK_IMAGINE_IMAGE_QUALITY: 'xai/grok-imagine-image-quality',
  QWEN_IMAGE_EDIT_PLUS_LORA: 'qwen/qwen-image-edit-plus-lora',
  QWEN_IMAGE_21: 'wavespeed-ai/qwen-image-2.1',
  QWEN_IMAGE_3: 'alibaba/qwen-image-3',
  FAL_WAN_27_IMAGE: 'fal-ai/wan/v2.7',
  FAL_WAN_27_PRO_IMAGE: 'fal-ai/wan/v2.7/pro',
  
  // Video Models
  KWAIVGI_KLING_V2_6: 'kwaivgi/kling-v2.6-motion-control',
  KWAIVGI_KLING_V3_MOTION: 'kwaivgi/kling-v3-motion-control',
  KWAIVGI_KLING_V2_6_PRO: 'kwaivgi/kling-v2.6',
  KWAIVGI_KLING_V3_VIDEO: 'kwaivgi/kling-v3-video',
  KWAIVGI_KLING_V3_OMNI_VIDEO: 'kwaivgi/kling-v3-omni-video',
  VEED_FABRIC_1_0: 'veed/fabric-1.0',
  MINIMAX_HAILUO_2_3_FAST: 'minimax/hailuo-2.3-fast',
  GOOGLE_VEO_3_1_FAST: 'google/veo-3.1-fast',
  BYTEDANCE_SEEDANCE_2_0: 'bytedance/seedance-2.0',
  BYTEDANCE_SEEDANCE_2_0_MINI: 'bytedance/seedance-2.0-mini',
  BYTEDANCE_SEEDANCE_2_5: 'bytedance/seedance-2.5',
  ALIBABA_HAPPY_HORSE: 'alibaba/happy-horse/v1.1',
  ALIBABA_HAPPY_HORSE_LEGACY: 'alibaba/happy-horse',
  GOOGLE_GEMINI_OMNI_FLASH: 'google/gemini-omni-flash',
  GOOGLE_NANO_BANANA_2_LITE: 'google/nano-banana-2-lite',
  MINIMAX_H3: 'minimax/h3',
  MINIMAX_H3_TEXT_TO_VIDEO: 'minimax/h3/text-to-video',
  MINIMAX_H3_IMAGE_TO_VIDEO: 'minimax/h3/image-to-video',
  MINIMAX_H3_REFERENCE_TO_VIDEO: 'minimax/h3/reference-to-video',
  PRUNAAI_P_VIDEO: 'prunaai/p-video',
  PRUNAAI_P_VIDEO_2: 'prunaai/p-video-2',
  XAI_GROK_IMAGINE_VIDEO: 'xai/grok-imagine-video',
  XAI_GROK_IMAGINE_VIDEO_1_5: 'xai/grok-imagine-video-1.5',
  KLING_V4: 'kling/v4',
  KLING_V4_FLASH: 'kling/v4/flash',
  WAN_30: 'alibaba/wan-3.0',
  WAN_30_PRIME: 'alibaba/wan-3.0-prime',
  FLUX_3_MAX: 'blackforestlabs/flux-3-max',
  MINIMAX_H3_MAX: 'minimax/h3-max',
  MINIMAX_H3_MAX_TURBO: 'minimax/h3-max-turbo',
  MINIMAX_H3_HIGHSPEED: 'minimax/h3-highspeed',
  MINIMAX_H3_LITE: 'minimax/h3-lite',

  // Audio Models
  GOOGLE_GEMINI_3_1_FLASH_TTS: 'google/gemini-3.1-flash-tts',
} as const;

/** Default model for image generation (used when no model is specified). */
export const DEFAULT_IMAGE_MODEL_IDENTIFIER = MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_26_FLARE;

export function isOpenAiGptImageFalIdentifier(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_2 ||
    identifier === MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_25_FLARE ||
    identifier === MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_25_SUNBURST ||
    identifier === MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_26_FLARE ||
    identifier === MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_26_SUNBURST
  );
}
/** Default model for motion copy generation. */
export const DEFAULT_MOTION_COPY_MODEL_IDENTIFIER = MODEL_IDENTIFIERS.KWAIVGI_KLING_V3_MOTION;

export function isMotionCopyModelIdentifier(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.KWAIVGI_KLING_V2_6 ||
    identifier === MODEL_IDENTIFIERS.KWAIVGI_KLING_V3_MOTION
  );
}

export function isHappyHorseModelIdentifier(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.ALIBABA_HAPPY_HORSE ||
    identifier === MODEL_IDENTIFIERS.ALIBABA_HAPPY_HORSE_LEGACY
  );
}

export function isGeminiOmniFlashModelIdentifier(identifier: string | null | undefined): boolean {
  return identifier === MODEL_IDENTIFIERS.GOOGLE_GEMINI_OMNI_FLASH;
}

export function isWan30ModelIdentifier(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.WAN_30 ||
    identifier === MODEL_IDENTIFIERS.WAN_30_PRIME
  );
}

export function isMinimaxH3ReplicateVariant(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.MINIMAX_H3_HIGHSPEED ||
    identifier === MODEL_IDENTIFIERS.MINIMAX_H3_LITE
  );
}

export function isMinimaxH3ModelIdentifier(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.MINIMAX_H3 ||
    identifier === MODEL_IDENTIFIERS.MINIMAX_H3_TEXT_TO_VIDEO ||
    identifier === MODEL_IDENTIFIERS.MINIMAX_H3_IMAGE_TO_VIDEO ||
    identifier === MODEL_IDENTIFIERS.MINIMAX_H3_REFERENCE_TO_VIDEO
  );
}

export function isMinimaxH3TextToVideoIdentifier(identifier: string | null | undefined): boolean {
  return identifier === MODEL_IDENTIFIERS.MINIMAX_H3_TEXT_TO_VIDEO;
}

export function isMinimaxH3ImageToVideoIdentifier(identifier: string | null | undefined): boolean {
  return identifier === MODEL_IDENTIFIERS.MINIMAX_H3_IMAGE_TO_VIDEO;
}

export function isMinimaxH3ReferenceToVideoIdentifier(identifier: string | null | undefined): boolean {
  return identifier === MODEL_IDENTIFIERS.MINIMAX_H3_REFERENCE_TO_VIDEO;
}

export function isMinimaxH3FalModelIdentifier(identifier: string | null | undefined): boolean {
  return (
    isMinimaxH3TextToVideoIdentifier(identifier) ||
    isMinimaxH3ImageToVideoIdentifier(identifier) ||
    isMinimaxH3ReferenceToVideoIdentifier(identifier)
  );
}

export function isSeedance25ModelIdentifier(identifier: string | null | undefined): boolean {
  return identifier === MODEL_IDENTIFIERS.BYTEDANCE_SEEDANCE_2_5;
}

export function isPrunaVideoModelIdentifier(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.PRUNAAI_P_VIDEO ||
    identifier === MODEL_IDENTIFIERS.PRUNAAI_P_VIDEO_2
  );
}

export function isSeedanceVideoModelIdentifier(identifier: string | null | undefined): boolean {
  return (
    identifier === MODEL_IDENTIFIERS.BYTEDANCE_SEEDANCE_2_0 ||
    identifier === MODEL_IDENTIFIERS.BYTEDANCE_SEEDANCE_2_0_MINI ||
    isSeedance25ModelIdentifier(identifier)
  );
}

export function getSeedanceMaxReferenceImages(identifier: string | null | undefined): number {
  return isSeedance25ModelIdentifier(identifier) ? 30 : 9;
}

/** Fal unified video models that route t2v / i2v / reference-to-video from one catalog id. */
export function usesFalMultimodalVideoInputs(identifier: string | null | undefined): boolean {
  return (
    isHappyHorseModelIdentifier(identifier) ||
    isGeminiOmniFlashModelIdentifier(identifier) ||
    isMinimaxH3ModelIdentifier(identifier) ||
    isMinimaxH3ReplicateVariant(identifier)
  );
}

export function normalizeMotionCopyModelIdentifier(
  identifier: string | null | undefined,
): string | null | undefined {
  if (identifier === MODEL_IDENTIFIERS.KWAIVGI_KLING_V2_6) {
    return MODEL_IDENTIFIERS.KWAIVGI_KLING_V3_MOTION;
  }

  return identifier;
}

// ============================================================================
// PARAMETER DEFINITIONS
// ============================================================================

// Google Nano Banana parameters
const GOOGLE_NANO_BANANA_PARAMS: ParameterDefinition[] = [
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Aspect ratio of the generated image',
    required: false,
    default: 'match_input_image',
    enum: ['match_input_image', '1:1', '16:9', '9:16', '4:3', '3:4'],
    ui_type: 'select',
  },
  {
    name: 'aspectRatio',
    type: 'string',
    label: 'Aspect Ratio (AI SDK)',
    description: 'Aspect ratio in format width:height',
    required: false,
    default: null,
    pattern: '^\\d+:\\d+$',
    ui_type: 'text',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Output resolution in format WIDTHxHEIGHT',
    required: false,
    default: '1024x1024',
    pattern: '^\\d+x\\d+$',
    ui_type: 'text',
  },
  {
    name: 'output_format',
    type: 'string',
    label: 'Output Format',
    description: 'Image output format',
    required: false,
    default: 'png',
    enum: ['jpg', 'png', 'webp'],
    ui_type: 'select',
  },
  {
    name: 'n',
    type: 'number',
    label: 'Number of Images',
    description: 'Number of images to generate',
    required: false,
    default: 1,
    min: 1,
    max: 4,
    ui_type: 'number',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Random seed for reproducibility',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

// Kling V2.6 Motion Control parameters
const KLING_V2_6_PARAMS: ParameterDefinition[] = [
  {
    name: 'mode',
    type: 'string',
    label: 'Mode',
    description: 'Model variant',
    required: false,
    default: 'pro',
    enum: ['pro', 'std'],
    ui_type: 'select',
  },
  {
    name: 'keep_original_sound',
    type: 'boolean',
    label: 'Keep Original Sound',
    description: 'Preserve original audio from reference video',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'character_orientation',
    type: 'string',
    label: 'Character Orientation',
    description: 'Character orientation setting',
    required: false,
    default: 'video',
    enum: ['image', 'video'],
    ui_type: 'select',
  },
];

// Kling V3 Motion Control parameters (same shape as V2.6: mode, keep_original_sound, character_orientation)
const KLING_V3_MOTION_PARAMS: ParameterDefinition[] = [
  {
    name: 'mode',
    type: 'string',
    label: 'Mode',
    description: 'std = 720p, pro = 1080p',
    required: false,
    default: 'pro',
    enum: ['pro', 'std'],
    ui_type: 'select',
  },
  {
    name: 'keep_original_sound',
    type: 'boolean',
    label: 'Keep Original Sound',
    description: 'Preserve original audio from reference video',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'character_orientation',
    type: 'string',
    label: 'Character Orientation',
    description: 'image = same as picture (max 10s), video = match reference (max 30s)',
    required: false,
    default: 'video',
    enum: ['image', 'video'],
    ui_type: 'select',
  },
  {
    name: 'face_lock',
    type: 'string',
    label: 'Face Lock',
    description: 'Enhanced facial identity lock (uses premium backend)',
    required: false,
    default: 'off',
    enum: ['off', 'reference', 'custom'],
    ui_type: 'select',
  },
];

// Veed Fabric 1.0 parameters
const FABRIC_1_0_PARAMS: ParameterDefinition[] = [
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Output video resolution',
    required: false,
    default: '720p',
    enum: ['720p', '480p'],
    ui_type: 'select',
  },
];

// Minimax Hailuo 2.3 Fast parameters
const HAILUO_2_3_FAST_PARAMS: ParameterDefinition[] = [
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Duration of the video in seconds. 10 seconds is only available for 768p resolution.',
    required: false,
    default: 6,
    min: 5,
    max: 10,
    ui_type: 'number',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Pick between 768p or 1080p resolution. 1080p supports only 6-second duration.',
    required: false,
    default: '768p',
    enum: ['768p', '1080p'],
    ui_type: 'select',
  },
  {
    name: 'prompt_optimizer',
    type: 'boolean',
    label: 'Prompt Optimizer',
    description: 'Use prompt optimizer',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'first_frame_image',
    type: 'string',
    label: 'First Frame Image',
    description: 'First frame image for video generation. The output video will have the same aspect ratio as this image.',
    required: false,
    default: null,
    ui_type: 'text',
  },
];

// Google Veo 3.1 Fast parameters
const VEO_3_1_FAST_PARAMS: ParameterDefinition[] = [
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Random seed. Omit for random generations',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
  {
    name: 'image',
    type: 'string',
    label: 'Input Image',
    description: 'Input image to start generating from. Ideal images are 16:9 or 9:16 and 1280x720 or 720x1280, depending on the aspect ratio you choose.',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Video duration in seconds',
    required: false,
    default: 8,
    min: 2,
    max: 10,
    ui_type: 'number',
  },
  {
    name: 'last_frame',
    type: 'string',
    label: 'Last Frame',
    description: 'Ending image for interpolation. When provided with an input image, creates a transition between the two images.',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Resolution of the generated video',
    required: false,
    default: '1080p',
    enum: ['720p', '1080p'],
    ui_type: 'select',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Video aspect ratio',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '1:1'],
    ui_type: 'select',
  },
  {
    name: 'generate_audio',
    type: 'boolean',
    label: 'Generate Audio',
    description: 'Generate audio with the video',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'negative_prompt',
    type: 'string',
    label: 'Negative Prompt',
    description: 'Description of what to exclude from the generated video',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
];

// Kling V3 Video parameters (kwaivgi/kling-v3-video)
const KLING_V3_VIDEO_PARAMS: ParameterDefinition[] = [
  {
    name: 'mode',
    type: 'string',
    label: 'Mode',
    description: 'standard = 720p, pro = 1080p',
    required: false,
    default: 'pro',
    enum: ['standard', 'pro'],
    ui_type: 'select',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Video duration in seconds (3–15)',
    required: false,
    default: 5,
    min: 3,
    max: 15,
    ui_type: 'number',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Ignored when start image is provided',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '1:1'],
    ui_type: 'select',
  },
  {
    name: 'generate_audio',
    type: 'boolean',
    label: 'Generate Audio',
    description: 'Generate native audio including lip sync',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'negative_prompt',
    type: 'string',
    label: 'Negative Prompt',
    description: 'What to exclude from the video',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
  {
    name: 'multi_prompt',
    type: 'string',
    label: 'Multi-shot (JSON)',
    description: 'JSON array of shots: [{"prompt": "...", "duration": N}]',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
];

// Kling V3 Omni Video parameters (kwaivgi/kling-v3-omni-video)
const KLING_V3_OMNI_VIDEO_PARAMS: ParameterDefinition[] = [
  {
    name: 'mode',
    type: 'string',
    label: 'Mode',
    description: 'standard = 720p, pro = 1080p',
    required: false,
    default: 'pro',
    enum: ['standard', 'pro'],
    ui_type: 'select',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Video duration in seconds (3–15). Ignored when editing with reference video.',
    required: false,
    default: 5,
    min: 3,
    max: 15,
    ui_type: 'number',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: '16:9, 9:16, or 1:1',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '1:1'],
    ui_type: 'select',
  },
  {
    name: 'video_reference_type',
    type: 'string',
    label: 'Reference Video Type',
    description: 'base = edit this video; feature = use style/camera for new content',
    required: false,
    default: 'feature',
    enum: ['feature', 'base'],
    ui_type: 'select',
  },
  {
    name: 'generate_audio',
    type: 'boolean',
    label: 'Generate Audio',
    description: 'Native audio (cannot use with reference video)',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'keep_original_sound',
    type: 'boolean',
    label: 'Keep Original Sound',
    description: 'Keep audio from reference video when editing',
    required: false,
    default: false,
    ui_type: 'switch',
  },
  {
    name: 'negative_prompt',
    type: 'string',
    label: 'Negative Prompt',
    description: 'What to exclude from the video',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
  {
    name: 'multi_prompt',
    type: 'string',
    label: 'Multi-shot (JSON)',
    description: 'JSON array of shots: [{"prompt": "...", "duration": N}]',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
];

// ByteDance Seedance 2.0 (bytedance/seedance-2.0)
const SEEDANCE_2_0_VIDEO_PARAMS: ParameterDefinition[] = [
  {
    name: 'image',
    type: 'string',
    label: 'First Frame',
    description: 'Optional first frame (not used with reference_images mode)',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'last_frame_image',
    type: 'string',
    label: 'Last Frame',
    description: 'Optional last frame (requires first frame; not used with reference_images)',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Seconds; use -1 for model-chosen length',
    required: false,
    default: 5,
    min: -1,
    max: 15,
    ui_type: 'number',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    required: false,
    default: '720p',
    enum: ['480p', '720p'],
    ui_type: 'select',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    required: false,
    default: '16:9',
    enum: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'],
    ui_type: 'select',
  },
  {
    name: 'generate_audio',
    type: 'boolean',
    label: 'Generate Audio',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'reference_audios',
    type: 'string',
    label: 'Reference audios',
    description:
      'Optional: up to 3 HTTPS URLs (wav/mp3). Label in prompt as [Audio1]; requires a reference image/video or first-frame image.',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

const SEEDANCE_2_5_VIDEO_PARAMS: ParameterDefinition[] = [
  {
    name: 'image',
    type: 'string',
    label: 'First Frame',
    description: 'Optional first frame (not used with reference_images mode)',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'last_frame_image',
    type: 'string',
    label: 'Last Frame',
    description: 'Optional last frame (requires first frame; not used with reference_images)',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: '4–30 seconds, or -1 for model-chosen length',
    required: false,
    default: 5,
    min: -1,
    max: 30,
    ui_type: 'number',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    required: false,
    default: '720p',
    enum: ['480p', '720p'],
    ui_type: 'select',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    required: false,
    default: '16:9',
    enum: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'],
    ui_type: 'select',
  },
  {
    name: 'generate_audio',
    type: 'boolean',
    label: 'Generate Audio',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'reference_audios',
    type: 'string',
    label: 'Reference audios',
    description:
      'Optional: up to 10 HTTPS URLs (wav/mp3). Label in prompt as [Audio1]; requires a reference image/video or first-frame image.',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

const HAPPY_HORSE_VIDEO_PARAMS: ParameterDefinition[] = [
  {
    name: 'enable_safety_checker',
    type: 'boolean',
    label: 'Safety checker',
    description: 'Enable content moderation for input and output',
    required: false,
    default: false,
    ui_type: 'switch',
  },
  {
    name: 'image',
    type: 'string',
    label: 'Start Frame',
    description: 'Optional first frame for image-to-video. Disabled when reference images are attached.',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Video duration in seconds',
    required: false,
    default: 5,
    enum: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    ui_type: 'select',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Output video resolution tier',
    required: false,
    default: '1080p',
    enum: ['720p', '1080p'],
    ui_type: 'select',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Used for text-to-video and reference-to-video. Ignored for image-to-video.',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', '9:21', '5:4', '4:5'],
    ui_type: 'select',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

const MINIMAX_H3_FAL_PRICING_CONFIG = {
  strategy: 'per_second' as const,
  defaultCreditsPerSecond: 40,
  tiers: [
    { match: { resolution: '480P' }, creditsPerSecond: 25 },
    { match: { resolution: '768P' }, creditsPerSecond: 40 },
    { match: { resolution: '2K' }, creditsPerSecond: 65 },
    { match: { resolution: '4K' }, creditsPerSecond: 80 },
  ],
};

const MINIMAX_H3_SHARED_FAL_PARAMS: ParameterDefinition[] = [
  {
    name: 'enable_prompt_expansion',
    type: 'boolean',
    label: 'Prompt expansion',
    description: 'Expand the prompt with a vision language model before generation',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Video duration in seconds',
    required: false,
    default: 5,
    enum: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    ui_type: 'select',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: '480P and 768P are native; 2K and 4K upscale a 768P base.',
    required: false,
    default: '768P',
    enum: ['480P', '768P', '2K', '4K'],
    ui_type: 'select',
    affects_pricing: true,
  },
];

const MINIMAX_H3_VIDEO_PARAMS: ParameterDefinition[] = [
  {
    name: 'image',
    type: 'string',
    label: 'Start Frame',
    description: 'Optional first frame for image-to-video. Disabled when reference images are attached.',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'last_frame_image',
    type: 'string',
    label: 'Last Frame',
    description: 'Optional last frame for first-to-last generation. Ignored in reference-to-video mode.',
    required: false,
    default: null,
    ui_type: 'text',
  },
  ...MINIMAX_H3_SHARED_FAL_PARAMS,
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Used for text-to-video and reference-to-video. Image-to-video follows the start frame.',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'],
    ui_type: 'select',
  },
];

const MINIMAX_H3_REPLICATE_PARAMS: ParameterDefinition[] = [
  {
    name: 'first_frame_image',
    type: 'string',
    label: 'First Frame',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'last_frame_image',
    type: 'string',
    label: 'Last Frame',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    required: false,
    default: 5,
    enum: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    ui_type: 'select',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    required: false,
    default: '768P',
    enum: ['768P', '2K'],
    ui_type: 'select',
    affects_pricing: true,
  },
  {
    name: 'ratio',
    type: 'string',
    label: 'Aspect Ratio',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    ui_type: 'select',
  },
];

const P_VIDEO_PARAMS: ParameterDefinition[] = [
  {
    name: 'disable_safety_filter',
    type: 'boolean',
    label: 'Disable safety filter',
    description: 'Disable prompt and input-image safety filtering',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'image',
    type: 'string',
    label: 'Input Image',
    description: 'Optional input image for image-to-video generation',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'audio',
    type: 'string',
    label: 'Input Audio',
    description: 'Optional audio clip to condition motion and timing',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'last_frame_image',
    type: 'string',
    label: 'Last Frame',
    description: 'Optional last frame reference image for steering the ending shot',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Video duration in seconds (1-10). Ignored when audio is provided.',
    required: false,
    default: 5,
    min: 1,
    max: 10,
    ui_type: 'number',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Ignored when an input image is provided',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '1:1'],
    ui_type: 'select',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Output video resolution',
    required: false,
    default: '720p',
    enum: ['720p', '1080p'],
    ui_type: 'select',
  },
  {
    name: 'fps',
    type: 'number',
    label: 'FPS',
    description: 'Frames per second of the output video',
    required: false,
    default: 24,
    enum: [24, 48],
    ui_type: 'select',
  },
  {
    name: 'draft',
    type: 'boolean',
    label: 'Draft Mode',
    description: 'Faster lower-quality preview mode',
    required: false,
    default: false,
    ui_type: 'switch',
  },
  {
    name: 'prompt_upsampling',
    type: 'boolean',
    label: 'Prompt Upsampling',
    description: 'Automatically enhance the prompt before generation',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Random seed for reproducible generation',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

// Kling V2.6 Pro parameters (kwaivgi/kling-v2.6)
const KLING_V2_6_PRO_PARAMS: ParameterDefinition[] = [
  {
    name: 'start_image',
    type: 'string',
    label: 'Start Image',
    description: 'First frame of the video',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Aspect ratio of the video (ignored if start image is provided)',
    required: false,
    default: '16:9',
    enum: ['16:9', '9:16', '1:1'],
    ui_type: 'select',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: 'Duration of the video in seconds',
    required: false,
    default: 5,
    min: 5,
    max: 10,
    ui_type: 'number',
  },
  {
    name: 'generate_audio',
    type: 'boolean',
    label: 'Generate Audio',
    description: 'Generate audio for the video',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'negative_prompt',
    type: 'string',
    label: 'Negative Prompt',
    description: 'Description of what to exclude from the generated video',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
];

// Grok Imagine Image parameters
const GROK_IMAGINE_PARAMS: ParameterDefinition[] = [
  {
    name: 'aspectRatio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Aspect ratio of the generated image',
    required: false,
    default: '1:1',
    enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2', '19.5:9', '9:19.5', '20:9', '9:20'],
    ui_type: 'select',
  },
  {
    name: 'n',
    type: 'number',
    label: 'Number of Images',
    description: 'Number of images to generate (max 10)',
    required: false,
    default: 1,
    min: 1,
    max: 10,
    ui_type: 'number',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Seed for reproducibility',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
  {
    name: 'image_url',
    type: 'string',
    label: 'Input Image URL',
    description: 'Source image for editing or style transfer (public URL or base64 data URI)',
    required: false,
    default: null,
    ui_type: 'text',
  },
];

const GROK_IMAGINE_IMAGE_2_PARAMS: ParameterDefinition[] = [
  {
    name: 'quality',
    type: 'string',
    label: 'Thinking',
    description: 'Reasoning pass before rendering. Off is faster and cheaper; On follows complex layouts more carefully',
    required: false,
    default: 'low',
    enum: ['low', 'medium'],
    ui_type: 'select',
    affects_pricing: true,
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Quality',
    description: 'Output resolution. 1K is faster; 2K is sharper',
    required: false,
    default: '1k',
    enum: ['1k', '2k'],
    ui_type: 'select',
  },
];

const GROK_IMAGINE_IMAGE_QUALITY_PARAMS: ParameterDefinition[] = [
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Aspect ratio of the generated image. Ignored when editing an input image.',
    required: false,
    default: '1:1',
    enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2', '19.5:9', '9:19.5', '20:9', '9:20'],
    ui_type: 'select',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Output resolution tier',
    required: false,
    default: '2k',
    enum: ['1k', '2k'],
    ui_type: 'select',
  },
];

// Flux Kontext Fast parameters
const FLUX_KONTEXT_FAST_PARAMS: ParameterDefinition[] = [
  {
    name: 'speed_mode',
    type: 'string',
    label: 'Speed Mode',
    description: 'Speed optimization level',
    required: false,
    default: 'Juiced 🔥',
    enum: ['Juiced 🔥', 'Fast', 'Standard'],
    ui_type: 'select',
  },
  {
    name: 'num_inference_steps',
    type: 'number',
    label: 'Inference Steps',
    description: 'Number of diffusion (inference) steps',
    required: false,
    default: 30,
    min: 1,
    max: 100,
    ui_type: 'number',
  },
  {
    name: 'guidance',
    type: 'number',
    label: 'Guidance Scale',
    description: 'Strength of the guidance during generation. Lower = looser; higher = closer to prompt',
    required: false,
    default: 3.5,
    min: 0,
    max: 20,
    step: 0.1,
    ui_type: 'slider',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Seed for random generation, for reproducibility. Use -1 for random',
    required: false,
    default: -1,
    min: -1,
    max: 2147483647,
    ui_type: 'number',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Aspect ratio of the output; by default matches input image if given',
    required: false,
    default: 'match_input_image',
    enum: ['match_input_image', '1:1', '16:9', '9:16', '4:3', '3:4'],
    ui_type: 'select',
  },
  {
    name: 'image_size',
    type: 'number',
    label: 'Image Size',
    description: 'Base image size on the longest side; sets scale of output',
    required: false,
    default: 1024,
    min: 512,
    max: 2048,
    ui_type: 'number',
  },
  {
    name: 'output_format',
    type: 'string',
    label: 'Output Format',
    description: 'Format of the output image',
    required: false,
    default: 'jpg',
    enum: ['jpg', 'png', 'webp'],
    ui_type: 'select',
  },
  {
    name: 'output_quality',
    type: 'number',
    label: 'Output Quality',
    description: 'Quality parameter (1-100) for lossy formats (jpg, webp)',
    required: false,
    default: 80,
    min: 1,
    max: 100,
    ui_type: 'slider',
  },
];

// Nano Banana Pro parameters
const NANO_BANANA_PRO_PARAMS: ParameterDefinition[] = [
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Aspect ratio of the generated image',
    required: false,
    default: 'match_input_image',
    enum: ['match_input_image', '1:1', '16:9', '9:16', '3:2', '2:3', '4:3', '3:4'],
    ui_type: 'select',
  },
  {
    name: 'resolution',
    type: 'string',
    label: 'Resolution',
    description: 'Output resolution. Nano Banana Pro supports up to 4K',
    required: false,
    default: '2K',
    enum: ['1K', '2K', '4K'],
    ui_type: 'select',
  },
  {
    name: 'output_format',
    type: 'string',
    label: 'Output Format',
    description: 'Desired image file format',
    required: false,
    default: 'jpg',
    enum: ['jpeg', 'png', 'webp'],
    ui_type: 'select',
  },
  {
    name: 'safety_filter_level',
    type: 'string',
    label: 'Safety Filter Level',
    description: 'Controls content filtering / moderation',
    required: false,
    default: 'block_only_high',
    enum: ['block_only_high', 'block_medium_and_above'],
    ui_type: 'select',
  },
  {
    name: 'num_images',
    type: 'number',
    label: 'Number of Images',
    description: 'How many image variants to generate',
    required: false,
    default: 1,
    min: 1,
    max: 10,
    ui_type: 'number',
  },
];

// GPT Image 1.5 parameters
const GPT_IMAGE_1_5_PARAMS: ParameterDefinition[] = [
  {
    name: 'background',
    type: 'string',
    label: 'Background',
    description: 'Background type. When transparent, output format must support transparency (png or webp)',
    required: false,
    default: 'auto',
    enum: ['transparent', 'opaque', 'auto'],
    ui_type: 'select',
  },
  {
    name: 'moderation',
    type: 'string',
    label: 'Moderation',
    description: 'Controls content moderation level',
    required: false,
    default: 'low',
    enum: ['low', 'auto'],
    ui_type: 'select',
  },
  {
    name: 'n',
    type: 'number',
    label: 'Number of Images',
    description: 'Number of images to generate',
    required: false,
    default: 1,
    min: 1,
    max: 10,
    ui_type: 'number',
  },
  {
    name: 'size',
    type: 'string',
    label: 'Size',
    description: 'Output image size',
    required: false,
    default: 'auto',
    enum: ['1024x1024', '1024x1536', '1536x1024', 'auto'],
    ui_type: 'select',
  },
  {
    name: 'quality',
    type: 'string',
    label: 'Quality',
    description: 'Image generation quality',
    required: false,
    default: 'auto',
    enum: ['low', 'medium', 'high', 'auto'],
    ui_type: 'select',
  },
  {
    name: 'output_format',
    type: 'string',
    label: 'Output Format',
    description: 'Image file format',
    required: false,
    default: 'png',
    enum: ['png', 'jpeg', 'webp'],
    ui_type: 'select',
  },
  {
    name: 'output_compression',
    type: 'number',
    label: 'Output Compression',
    description: 'Compression level 0-100% for webp or jpeg',
    required: false,
    default: 100,
    min: 0,
    max: 100,
    ui_type: 'slider',
  },
];

// Seedream 4.5 parameters (Replicate bytedance/seedream-4.5)
const SEEDREAM_4_5_REPLICATE_PARAMS: ParameterDefinition[] = [
  {
    name: 'size',
    type: 'string',
    label: 'Size',
    description: 'Image resolution: 2K (2048px), 4K (4096px), or custom for specific dimensions.',
    required: false,
    default: '2K',
    enum: ['2K', '4K', 'custom'],
    ui_type: 'select',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Aspect ratio when size is not custom. Use match_input_image to match a reference.',
    required: false,
    default: 'match_input_image',
    enum: ['match_input_image', '1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'],
    ui_type: 'select',
  },
  {
    name: 'width',
    type: 'number',
    label: 'Width',
    description: 'Custom width when size is custom. Range 1024-4096 px.',
    required: false,
    default: null,
    min: 1024,
    max: 4096,
    ui_type: 'number',
  },
  {
    name: 'height',
    type: 'number',
    label: 'Height',
    description: 'Custom height when size is custom. Range 1024-4096 px.',
    required: false,
    default: null,
    min: 1024,
    max: 4096,
    ui_type: 'number',
  },
  {
    name: 'sequential_image_generation',
    type: 'string',
    label: 'Sequential Image Generation',
    description: 'disabled generates one image; auto may produce related multi-image sets.',
    required: false,
    default: 'disabled',
    enum: ['disabled', 'auto'],
    ui_type: 'select',
  },
  {
    name: 'max_images',
    type: 'number',
    label: 'Max Images',
    description: 'Max images when sequential mode is auto. Total input + generated cannot exceed 15.',
    required: false,
    default: 1,
    min: 1,
    max: 15,
    ui_type: 'number',
  },
  {
    name: 'enhance_prompt',
    type: 'boolean',
    label: 'Enhance Prompt',
    description: 'Apply prompt enhancement for higher quality (slower).',
    required: false,
    default: true,
    ui_type: 'switch',
  },
];

// Seedream 5.0 lite parameters (Replicate bytedance/seedream-5-lite)
const SEEDREAM_5_LITE_PARAMS: ParameterDefinition[] = [
  {
    name: 'size',
    type: 'string',
    label: 'Size',
    description: 'Pre-set image resolution (2K / 3K)',
    required: false,
    default: '2K',
    enum: ['2K', '3K'],
    ui_type: 'select',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    description: 'Output aspect ratio',
    required: false,
    default: '1:1',
    enum: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'],
    ui_type: 'select',
  },
  {
    name: 'sequential_image_generation',
    type: 'string',
    label: 'Sequential Image Generation',
    description: 'Generate sets of related images in one request',
    required: false,
    default: 'disabled',
    enum: ['disabled', 'auto'],
    ui_type: 'select',
  },
  {
    name: 'max_images',
    type: 'number',
    label: 'Max Images',
    description: 'Max images when sequential mode is enabled',
    required: false,
    default: 1,
    min: 1,
    max: 14,
    ui_type: 'number',
  },
  {
    name: 'num_images',
    type: 'number',
    label: 'Number of Images',
    description: 'Number of separate generations',
    required: false,
    default: 1,
    min: 1,
    max: 10,
    ui_type: 'number',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Random seed for reproducible results',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

// Z-Image Turbo (prunaai/z-image-turbo)
const Z_IMAGE_TURBO_PARAMS: ParameterDefinition[] = [
  {
    name: 'width',
    type: 'number',
    label: 'Width',
    description: 'Width of the generated image',
    required: false,
    default: 1024,
    min: 64,
    max: 2048,
    ui_type: 'number',
  },
  {
    name: 'height',
    type: 'number',
    label: 'Height',
    description: 'Height of the generated image',
    required: false,
    default: 1024,
    min: 64,
    max: 2048,
    ui_type: 'number',
  },
  {
    name: 'num_inference_steps',
    type: 'number',
    label: 'Inference Steps',
    required: false,
    default: 8,
    min: 1,
    max: 50,
    ui_type: 'number',
  },
  {
    name: 'guidance_scale',
    type: 'number',
    label: 'Guidance Scale',
    description: 'Use 0 for Turbo models',
    required: false,
    default: 0,
    min: 0,
    max: 20,
    ui_type: 'slider',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
  {
    name: 'go_fast',
    type: 'boolean',
    label: 'Go Fast',
    required: false,
    default: false,
    ui_type: 'switch',
  },
  {
    name: 'output_format',
    type: 'string',
    label: 'Output Format',
    required: false,
    default: 'jpg',
    enum: ['png', 'jpg', 'webp'],
    ui_type: 'select',
  },
  {
    name: 'output_quality',
    type: 'number',
    label: 'Output Quality',
    required: false,
    default: 80,
    min: 0,
    max: 100,
    ui_type: 'slider',
  },
];

const FAL_SEEDREAM_PRO_IMAGE_PARAMS: ParameterDefinition[] = [
  {
    name: 'enable_safety_checker',
    type: 'boolean',
    label: 'Safety checker',
    description: 'Enable content moderation for input and output',
    required: false,
    default: false,
    ui_type: 'switch',
  },
  {
    name: 'size',
    type: 'string',
    label: 'Resolution preset',
    description: 'Fal auto resolution preset (1K / 2K)',
    required: false,
    default: '2K',
    enum: ['1K', '2K'],
    ui_type: 'select',
  },
  {
    name: 'num_images',
    type: 'number',
    label: 'Number of Images',
    description: 'Number of separate generations to run',
    required: false,
    default: 1,
    min: 1,
    max: 6,
    ui_type: 'number',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Random seed for reproducibility',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

const FAL_SEEDREAM_IMAGE_PARAMS: ParameterDefinition[] = [
  {
    name: 'enable_safety_checker',
    type: 'boolean',
    label: 'Safety checker',
    description: 'Enable content moderation for input and output',
    required: false,
    default: false,
    ui_type: 'switch',
  },
  {
    name: 'size',
    type: 'string',
    label: 'Resolution preset',
    description: 'Fal auto resolution preset (2K / 3K / 4K where supported)',
    required: false,
    default: '2K',
    enum: ['2K', '3K', '4K'],
    ui_type: 'select',
  },
  {
    name: 'num_images',
    type: 'number',
    label: 'Number of Images',
    description: 'Number of separate generations to run',
    required: false,
    default: 1,
    min: 1,
    max: 6,
    ui_type: 'number',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Random seed for reproducibility',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
];

const FAL_WAN_IMAGE_PARAMS: ParameterDefinition[] = [
  {
    name: 'enable_safety_checker',
    type: 'boolean',
    label: 'Safety checker',
    description: 'Enable content moderation for input and output',
    required: false,
    default: false,
    ui_type: 'switch',
  },
  {
    name: 'negative_prompt',
    type: 'string',
    label: 'Negative Prompt',
    description: 'Description of what to exclude from the generated image',
    required: false,
    default: null,
    ui_type: 'textarea',
  },
  {
    name: 'num_images',
    type: 'number',
    label: 'Number of Images',
    description: 'Number of output images to generate',
    required: false,
    default: 1,
    min: 1,
    max: 4,
    ui_type: 'number',
  },
  {
    name: 'enable_prompt_expansion',
    type: 'boolean',
    label: 'Prompt Expansion',
    description: 'Expand brief edit prompts before generation',
    required: false,
    default: true,
    ui_type: 'switch',
  },
  {
    name: 'seed',
    type: 'number',
    label: 'Seed',
    description: 'Random seed for reproducibility',
    required: false,
    default: null,
    min: 0,
    max: 2147483647,
    ui_type: 'number',
  },
  {
    name: 'image_size',
    type: 'string',
    label: 'Image Size',
    description: 'Fal image size preset',
    required: false,
    default: 'square_hd',
    enum: ['square_hd', 'square', 'portrait_4_3', 'portrait_16_9', 'landscape_4_3', 'landscape_16_9'],
    ui_type: 'select',
  },
];

const GOOGLE_GEMINI_3_1_FLASH_TTS_PARAMS: ParameterDefinition[] = [
  {
    name: 'voice',
    type: 'string',
    label: 'Voice',
    description: 'Gemini voice preset to use for speech synthesis',
    required: true,
    default: 'Kore',
    ui_type: 'text',
  },
  {
    name: 'prompt',
    type: 'string',
    label: 'Style Prompt',
    description: 'Delivery instructions for tone, pace, emotion, or character context',
    required: false,
    default: 'Say the following naturally.',
    ui_type: 'textarea',
  },
  {
    name: 'language_code',
    type: 'string',
    label: 'Language Code',
    description: 'BCP-47 language code for the spoken output',
    required: false,
    default: 'en-US',
    ui_type: 'text',
  },
];

// ============================================================================
// MODEL DEFINITIONS
// ============================================================================

/**
 * Google Nano Banana - High-quality image generation
 */
export const GOOGLE_NANO_BANANA_MODEL: Model = {
  id: 'model-google-nano-banana',
  identifier: MODEL_IDENTIFIERS.GOOGLE_NANO_BANANA,
  name: 'Google Nano Banana',
  description: 'High-quality image generation model by Google',
  type: 'image',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.005,
  parameters: {
    parameters: GOOGLE_NANO_BANANA_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Kling V2.6 Motion Control - Advanced video generation with motion control
 */
export const KLING_V2_6_MODEL: Model = {
  id: 'model-kling-v2.6',
  identifier: MODEL_IDENTIFIERS.KWAIVGI_KLING_V2_6,
  name: 'Kling V2.6 Motion Control',
  description: 'Advanced video generation with motion control',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.05,
  parameters: {
    parameters: KLING_V2_6_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Kling V3 Motion Control - Transfer motion from reference video to character image
 */
export const KLING_V3_MOTION_MODEL: Model = {
  id: 'model-kling-v3-motion-control',
  identifier: MODEL_IDENTIFIERS.KWAIVGI_KLING_V3_MOTION,
  name: 'Kling 3.0 Motion Control',
  description: 'Transfer character motion from a reference video to any image. Improved consistency, 720p/1080p.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.05,
  parameters: {
    parameters: KLING_V3_MOTION_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Veed Fabric 1.0 - Lip sync video generation
 */
export const FABRIC_1_0_MODEL: Model = {
  id: 'model-fabric-1.0',
  identifier: MODEL_IDENTIFIERS.VEED_FABRIC_1_0,
  name: 'Veed Fabric 1.0',
  description: 'Lip sync video generation model',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.025,
  parameters: {
    parameters: FABRIC_1_0_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Minimax Hailuo 2.3 Fast - Fast image-to-video generation
 */
export const HAILUO_2_3_FAST_MODEL: Model = {
  id: 'model-hailuo-2.3-fast',
  identifier: MODEL_IDENTIFIERS.MINIMAX_HAILUO_2_3_FAST,
  name: 'Hailuo 2.3 Fast',
  description: 'A lower-latency image-to-video version of Hailuo 2.3 that preserves core motion quality, visual consistency, and stylization performance while enabling faster iteration cycles.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.04,
  parameters: {
    parameters: HAILUO_2_3_FAST_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Google Veo 3.1 Fast - High-fidelity video with context-aware audio
 */
export const VEO_3_1_FAST_MODEL: Model = {
  id: 'model-veo-3.1-fast',
  identifier: MODEL_IDENTIFIERS.GOOGLE_VEO_3_1_FAST,
  name: 'Veo 3.1 Fast',
  description: 'New and improved version of Veo 3 Fast, with higher-fidelity video, context-aware audio and last frame support',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.06,
  parameters: {
    parameters: VEO_3_1_FAST_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Kling V2.6 Pro - Top-tier image-to-video with cinematic visuals
 */
export const KLING_V2_6_PRO_MODEL: Model = {
  id: 'model-kling-v2.6-pro',
  identifier: MODEL_IDENTIFIERS.KWAIVGI_KLING_V2_6_PRO,
  name: 'Kling V2.6 Pro',
  description: 'Kling 2.6 Pro: Top-tier image-to-video with cinematic visuals, fluid motion, and native audio generation',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.075,
  parameters: {
    parameters: KLING_V2_6_PRO_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Kling Video 3.0 - Cinematic video up to 15s, native audio, multi-shot
 */
export const KLING_V3_VIDEO_MODEL: Model = {
  id: 'model-kling-v3-video',
  identifier: MODEL_IDENTIFIERS.KWAIVGI_KLING_V3_VIDEO,
  name: 'Kling Video 3.0',
  description: 'Generate cinematic videos up to 15 seconds from text or images. Native audio, lip sync, and multi-shot mode.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.1,
  parameters: {
    parameters: KLING_V3_VIDEO_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Kling Video 3.0 Omni - Unified text/image/video, reference images, editing, multi-shot
 */
export const KLING_V3_OMNI_VIDEO_MODEL: Model = {
  id: 'model-kling-v3-omni-video',
  identifier: MODEL_IDENTIFIERS.KWAIVGI_KLING_V3_OMNI_VIDEO,
  name: 'Kling Video 3.0 Omni',
  description: 'Unified video model: text/image/video input, reference images (<<<image_1>>>), video editing or style reference, multi-shot, native audio.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.125,
  parameters: {
    parameters: KLING_V3_OMNI_VIDEO_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * ByteDance Seedance 2.0, multimodal video with native audio
 */
export const SEEDANCE_2_0_VIDEO_MODEL: Model = {
  id: 'model-bytedance-seedance-2.0',
  identifier: MODEL_IDENTIFIERS.BYTEDANCE_SEEDANCE_2_0,
  name: 'Seedance 2.0',
  description:
    'ByteDance Seedance 2.0: text-to-video, first/last frame, reference images and videos, synchronized audio.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 100,
  parameters: {
    parameters: SEEDANCE_2_0_VIDEO_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const SEEDANCE_2_0_MINI_VIDEO_MODEL: Model = {
  id: 'model-bytedance-seedance-2.0-mini',
  identifier: MODEL_IDENTIFIERS.BYTEDANCE_SEEDANCE_2_0_MINI,
  name: 'Seedance 2.0 Mini',
  description:
    'Lower-cost Seedance 2.0 for high-volume 480p/720p video with native audio, first/last frame, and multimodal references.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 150,
  model_cost_per_second: 30,
  parameters: {
    parameters: SEEDANCE_2_0_VIDEO_PARAMS,
  },
  supports_reference_image: true,
  supports_reference_video: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  supports_last_frame: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const SEEDANCE_2_5_VIDEO_MODEL: Model = {
  id: 'model-bytedance-seedance-2.5',
  identifier: MODEL_IDENTIFIERS.BYTEDANCE_SEEDANCE_2_5,
  name: 'Seedance 2.5',
  description:
    'ByteDance Seedance 2.5: up to 30s multimodal video with native audio. Text/image on Replicate; video references via Fal.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 450,
  model_cost_per_second: 90,
  parameters: {
    parameters: SEEDANCE_2_5_VIDEO_PARAMS,
  },
  supports_reference_image: true,
  supports_reference_video: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  supports_last_frame: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const HAPPY_HORSE_VIDEO_MODEL: Model = {
  id: 'model-happy-horse-v1.1',
  identifier: MODEL_IDENTIFIERS.ALIBABA_HAPPY_HORSE,
  name: 'Happy Horse 1.1',
  description:
    'Alibaba Happy Horse 1.1 on fal: text-to-video, image-to-video, or reference-to-video under one model selector.',
  type: 'video',
  provider: 'fal',
  is_active: true,
  model_cost: 100,
  parameters: {
    parameters: HAPPY_HORSE_VIDEO_PARAMS,
  },
  supports_reference_image: true,
  supports_reference_video: false,
  supports_first_frame: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const GEMINI_OMNI_FLASH_VIDEO_MODEL: Model = {
  id: 'model-gemini-omni-flash',
  identifier: MODEL_IDENTIFIERS.GOOGLE_GEMINI_OMNI_FLASH,
  name: 'Gemini Omni Flash 1.2',
  description:
    'Gemini Omni Flash 1.2 on fal: 3 to 15 second video with audio, from text, images, or an existing clip.',
  type: 'video',
  provider: 'fal',
  is_active: true,
  model_cost: 30,
  model_cost_per_second: 30,
  parameters: {
    parameters: [
      {
        name: 'image',
        type: 'string',
        label: 'Start Frame',
        description: 'Optional first frame for image-to-video. Disabled when reference images are attached.',
        required: false,
        default: null,
        ui_type: 'text',
      },
      {
        name: 'aspect_ratio',
        type: 'string',
        label: 'Aspect Ratio',
        description: 'Used for text-to-video and reference-to-video.',
        required: false,
        default: '16:9',
        enum: ['16:9', '9:16'],
        ui_type: 'select',
      },
      {
        name: 'duration',
        type: 'number',
        label: 'Duration',
        description: 'Video duration in seconds',
        required: false,
        default: 8,
        min: 3,
        max: 15,
        ui_type: 'number',
      },
      {
        name: 'resolution',
        type: 'string',
        label: 'Resolution',
        description: 'Output resolution. Higher resolutions cost more.',
        required: false,
        default: '720p',
        enum: ['360p', '720p', '1080p', '4k'],
        ui_type: 'select',
      },
    ],
  },
  aspect_ratios: ['16:9', '9:16'],
  default_aspect_ratio: '16:9',
  supports_reference_image: true,
  supports_reference_video: true,
  supports_first_frame: true,
  duration_options: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const NANO_BANANA_2_LITE_MODEL: Model = {
  id: 'model-nano-banana-2-lite',
  identifier: MODEL_IDENTIFIERS.GOOGLE_NANO_BANANA_2_LITE,
  name: 'Nano Banana 2 Lite',
  description:
    'Fast, cost-efficient Nano Banana on fal: text-to-image and multi-reference editing at 1K with low safety filtering.',
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 10,
  parameters: {
    parameters: [
      {
        name: 'aspect_ratio',
        type: 'string',
        label: 'Aspect Ratio',
        required: false,
        default: 'auto',
        enum: ['auto', 'match_input_image', '21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '4:1', '1:4', '8:1', '1:8'],
        ui_type: 'select',
      },
      {
        name: 'num_images',
        type: 'number',
        label: 'Number of images',
        required: false,
        default: 1,
        min: 1,
        max: 4,
        ui_type: 'number',
      },
      {
        name: 'output_format',
        type: 'string',
        label: 'Output format',
        required: false,
        default: 'png',
        enum: ['png', 'jpeg', 'webp'],
        ui_type: 'select',
      },
      {
        name: 'safety_tolerance',
        type: 'string',
        label: 'Safety tolerance',
        description: '1 is strictest, 6 is least strict.',
        required: false,
        default: '6',
        enum: ['1', '2', '3', '4', '5', '6'],
        ui_type: 'select',
      },
    ],
  },
  aspect_ratios: ['auto', 'match_input_image', '21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16', '4:1', '1:4', '8:1', '1:8'],
  default_aspect_ratio: 'auto',
  supports_reference_image: true,
  max_images: 4,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const MINIMAX_H3_VIDEO_MODEL: Model = {
  id: 'model-minimax-h3',
  identifier: MODEL_IDENTIFIERS.MINIMAX_H3,
  name: 'MiniMax H3',
  description:
    'MiniMax H3 on fal: one selector for text-to-video, first/last frame, or reference-to-video with images, clips, and audio.',
  type: 'video',
  provider: 'fal',
  is_active: true,
  model_cost: 200,
  model_cost_per_second: 40,
  pricing_config: MINIMAX_H3_FAL_PRICING_CONFIG,
  parameters: {
    parameters: MINIMAX_H3_VIDEO_PARAMS,
  },
  aspect_ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'],
  default_aspect_ratio: '16:9',
  supports_reference_image: true,
  supports_reference_video: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  supports_last_frame: true,
  duration_options: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  max_images: 9,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const MINIMAX_H3_REPLICATE_VARIANT_FRAME_PARAMS: ParameterDefinition[] = [
  {
    name: 'first_frame_image',
    type: 'string',
    label: 'First Frame',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'last_frame_image',
    type: 'string',
    label: 'Last Frame',
    required: false,
    default: null,
    ui_type: 'text',
  },
  {
    name: 'duration',
    type: 'number',
    label: 'Duration',
    description: '4 to 15 seconds.',
    required: false,
    default: 5,
    enum: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    ui_type: 'select',
  },
  {
    name: 'aspect_ratio',
    type: 'string',
    label: 'Aspect Ratio',
    required: false,
    default: '16:9',
    enum: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    ui_type: 'select',
  },
];

const MINIMAX_H3_HIGHSPEED_PRICING_CONFIG = {
  strategy: 'per_second' as const,
  defaultCreditsPerSecond: 25,
  tiers: [],
};

const MINIMAX_H3_LITE_PRICING_CONFIG = {
  strategy: 'per_second' as const,
  defaultCreditsPerSecond: 20,
  tiers: [{ match: { resolution: '480P' }, creditsPerSecond: 10 }],
};

export const MINIMAX_H3_HIGHSPEED_VIDEO_MODEL: Model = {
  id: 'model-minimax-h3-highspeed',
  identifier: MODEL_IDENTIFIERS.MINIMAX_H3_HIGHSPEED,
  name: 'MiniMax H3 Highspeed',
  description:
    'MiniMax H3 Highspeed on WaveSpeed. 768P video from text, a start frame, or up to 9 images, 3 videos, and 3 audio clips.',
  type: 'video',
  provider: 'wavespeed',
  is_active: true,
  model_cost: 125,
  model_cost_per_second: 25,
  pricing_config: MINIMAX_H3_HIGHSPEED_PRICING_CONFIG,
  parameters: {
    parameters: MINIMAX_H3_REPLICATE_VARIANT_FRAME_PARAMS,
  },
  aspect_ratios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
  default_aspect_ratio: '16:9',
  supports_reference_image: true,
  supports_reference_video: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  supports_last_frame: true,
  duration_options: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  max_images: 9,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const MINIMAX_H3_LITE_VIDEO_MODEL: Model = {
  id: 'model-minimax-h3-lite',
  identifier: MODEL_IDENTIFIERS.MINIMAX_H3_LITE,
  name: 'MiniMax H3 Lite',
  description:
    'MiniMax H3 Lite on Replicate. Draft video at 480P or 768P, with a start frame or image, video, and audio references.',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 100,
  model_cost_per_second: 20,
  pricing_config: MINIMAX_H3_LITE_PRICING_CONFIG,
  parameters: {
    parameters: [
      ...MINIMAX_H3_REPLICATE_VARIANT_FRAME_PARAMS,
      {
        name: 'resolution',
        type: 'string',
        label: 'Resolution',
        required: false,
        default: '768P',
        enum: ['480P', '768P'],
        ui_type: 'select',
        affects_pricing: true,
      },
    ],
  },
  aspect_ratios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
  default_aspect_ratio: '16:9',
  supports_reference_image: true,
  supports_reference_video: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  supports_last_frame: true,
  duration_options: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  max_images: 9,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const MINIMAX_H3_REPLICATE_VIDEO_MODEL: Model = {
  id: 'model-minimax-h3-replicate',
  identifier: 'minimax/h3-replicate',
  name: 'MiniMax H3 (Replicate)',
  description: 'MiniMax H3 on Replicate. Kept inactive; generation uses fal MiniMax H3 instead.',
  type: 'video',
  provider: 'replicate',
  is_active: false,
  model_cost: 200,
  model_cost_per_second: 40,
  parameters: {
    parameters: MINIMAX_H3_REPLICATE_PARAMS,
  },
  aspect_ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  default_aspect_ratio: '16:9',
  supports_reference_image: true,
  supports_reference_video: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  supports_last_frame: true,
  duration_options: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  max_images: 9,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const P_VIDEO_MODEL: Model = {
  id: 'model-pruna-p-video',
  identifier: MODEL_IDENTIFIERS.PRUNAAI_P_VIDEO,
  name: 'P-Video',
  description:
    'Pruna AI unified video model for text-to-video, image-to-video, and audio-conditioned video generation.',
  type: 'video',
  provider: 'replicate',
  is_active: false,
  model_cost: 50,
  model_cost_per_second: 10,
  parameters: {
    parameters: P_VIDEO_PARAMS,
  },
  supports_reference_image: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const P_VIDEO_2_PARAMS: ParameterDefinition[] = [
  ...P_VIDEO_PARAMS.filter((param) => param.name !== 'disable_safety_filter').map((param) =>
    param.name === 'duration'
      ? {
          ...param,
          description: 'Video duration in seconds (1-20). Ignored when audio is provided.',
          max: 20,
        }
      : param,
  ),
  {
    name: 'save_audio',
    type: 'boolean',
    label: 'Save Audio',
    description: 'Keep generated audio, including native speech and lip-sync',
    required: false,
    default: true,
    ui_type: 'switch',
  },
];

export const P_VIDEO_2_MODEL: Model = {
  id: 'model-pruna-p-video-2',
  identifier: MODEL_IDENTIFIERS.PRUNAAI_P_VIDEO_2,
  name: 'P-Video 2',
  description: 'Premium text, image, and audio video with native speech',
  type: 'video',
  provider: 'replicate',
  is_active: true,
  model_cost: 50,
  model_cost_per_second: 10,
  pricing_config: {
    strategy: 'per_second',
    defaultCreditsPerSecond: 10,
    tiers: [
      { match: { resolution: '720p', draft: false }, creditsPerSecond: 10 },
      { match: { resolution: '720p', draft: true }, creditsPerSecond: 6 },
      { match: { resolution: '1080p', draft: false }, creditsPerSecond: 20 },
      { match: { resolution: '1080p', draft: true }, creditsPerSecond: 12 },
    ],
  },
  parameters: {
    parameters: P_VIDEO_2_PARAMS,
  },
  aspect_ratios: ['16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '1:1'],
  default_aspect_ratio: '16:9',
  supports_reference_image: true,
  supports_reference_audio: true,
  supports_first_frame: true,
  supports_last_frame: true,
  duration_options: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Flux Kontext Fast - Ultra fast image generation
 */
export const FLUX_KONTEXT_FAST_MODEL: Model = {
  id: 'model-flux-kontext-fast',
  identifier: MODEL_IDENTIFIERS.PRUNAAI_FLUX_KONTEXT_FAST,
  name: 'Flux Kontext Fast',
  description: 'Ultra fast flux kontext endpoint for image generation',
  type: 'image',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.01,
  parameters: {
    parameters: FLUX_KONTEXT_FAST_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Grok Imagine - xAI's image generation model
 */
export const GROK_IMAGINE_MODEL: Model = {
  id: 'model-grok-imagine',
  identifier: MODEL_IDENTIFIERS.XAI_GROK_IMAGINE,
  name: 'Grok Imagine',
  description: 'xAI Grok Imagine image generation model with support for creating images from text prompts',
  type: 'image',
  provider: 'xai',
  is_active: true,
  model_cost: 0.02,
  parameters: {
    parameters: GROK_IMAGINE_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const GROK_IMAGINE_IMAGE_2_MODEL: Model = {
  id: 'model-grok-imagine-image-2',
  identifier: MODEL_IDENTIFIERS.XAI_GROK_IMAGINE_IMAGE_2,
  name: 'Grok Image 2',
  description: 'Create structured visuals with strong prompt following, readable text, and precise image edits.',
  type: 'image',
  provider: 'gateway',
  is_active: true,
  model_cost: 20,
  pricing_config: {
    strategy: 'tiered_per_output',
    defaultCredits: 20,
    dimensions: [
      {
        parameter: 'quality',
        values: { low: 10, medium: 20, high: 20 },
      },
    ],
  },
  parameters: {
    parameters: GROK_IMAGINE_IMAGE_2_PARAMS,
  },
  aspect_ratios: [
    'auto',
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '2:1',
    '1:2',
    '21:9',
    '5:2',
    '20:9',
    '9:20',
    '19.5:9',
    '9:19.5',
  ],
  default_aspect_ratio: '1:1',
  supports_reference_image: true,
  max_images: 4,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const GROK_IMAGINE_IMAGE_QUALITY_MODEL: Model = {
  id: 'model-grok-imagine-image-quality',
  identifier: MODEL_IDENTIFIERS.XAI_GROK_IMAGINE_IMAGE_QUALITY,
  name: 'Grok Imagine Quality',
  description:
    'xAI higher-quality image model on Replicate with sharper details, stronger text rendering, image editing, and 2k output.',
  type: 'image',
  provider: 'replicate',
  is_active: true,
  model_cost: 35,
  parameters: {
    parameters: GROK_IMAGINE_IMAGE_QUALITY_PARAMS,
  },
  supports_reference_image: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Nano Banana Pro - State of the art image generation and editing
 */
export const NANO_BANANA_PRO_MODEL: Model = {
  id: 'model-nano-banana-pro',
  identifier: MODEL_IDENTIFIERS.GOOGLE_NANO_BANANA_PRO,
  name: 'Nano Banana Pro',
  description: "Google's state of the art image generation and editing model",
  type: 'image',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.015,
  parameters: {
    parameters: NANO_BANANA_PRO_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * GPT Image 1.5 - OpenAI's latest image generation model
 */
export const GPT_IMAGE_1_5_MODEL: Model = {
  id: 'model-gpt-image-1.5',
  identifier: MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_1_5,
  name: 'GPT Image 1.5',
  description:
    "OpenAI's latest image generation model with better instruction following and adherence to prompts",
  type: 'image',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.02,
  parameters: {
    parameters: GPT_IMAGE_1_5_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const GPT_IMAGE_25_PARAMS: ParameterDefinition[] = [
  {
    name: 'quality',
    type: 'string',
    label: 'Quality',
    description: 'Generation quality. Higher settings increase detail, latency, and cost.',
    required: false,
    default: 'high',
    enum: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'],
    ui_type: 'select',
  },
  {
    name: 'output_format',
    type: 'string',
    label: 'Output Format',
    description: 'Image file format',
    required: false,
    default: 'png',
    enum: ['png', 'jpeg', 'webp'],
    ui_type: 'select',
  },
];

export const GPT_IMAGE_25_FLARE_MODEL: Model = {
  id: 'model-gpt-image-2.5-flare',
  identifier: MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_25_FLARE,
  name: 'GPT Image 2.5 Flare',
  description:
    "OpenAI's default image model on Fal: faster than GPT Image 2, with text-to-image and precise edits including transparent backgrounds.",
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 40,
  parameters: {
    parameters: GPT_IMAGE_25_PARAMS,
  },
  supports_reference_image: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const GPT_IMAGE_25_SUNBURST_MODEL: Model = {
  id: 'model-gpt-image-2.5-sunburst',
  identifier: MODEL_IDENTIFIERS.OPENAI_GPT_IMAGE_25_SUNBURST,
  name: 'GPT Image 2.5 Sunburst',
  description:
    "OpenAI's precision image model on Fal for premium detail and tighter edits, with longer generation times than Flare.",
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 40,
  parameters: {
    parameters: GPT_IMAGE_25_PARAMS,
  },
  supports_reference_image: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const FAL_WAN_27_IMAGE_MODEL: Model = {
  id: 'model-fal-wan-2.7-image',
  identifier: MODEL_IDENTIFIERS.FAL_WAN_27_IMAGE,
  name: 'Wan 2.7 Image',
  description: 'WAN 2.7 on fal for text-to-image and text-guided image editing under one selector item.',
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 20,
  parameters: {
    parameters: FAL_WAN_IMAGE_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const FAL_WAN_27_PRO_IMAGE_MODEL: Model = {
  id: 'model-fal-wan-2.7-pro-image',
  identifier: MODEL_IDENTIFIERS.FAL_WAN_27_PRO_IMAGE,
  name: 'Wan 2.7 Pro Image',
  description: 'WAN 2.7 Pro on fal for text-to-image and text-guided image editing under one selector item.',
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 50,
  parameters: {
    parameters: FAL_WAN_IMAGE_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Seedream 4.5 - Upgraded Bytedance image model (fal, live)
 */
export const SEEDREAM_4_5_MODEL: Model = {
  id: 'model-seedream-4.5',
  identifier: MODEL_IDENTIFIERS.BYTEDANCE_SEEDREAM_4_5,
  name: 'Seedream 4.5',
  description:
    'Seedream 4.5 on fal: text-to-image and multi-reference image editing with up to 4K output. Safety checker is disabled by default.',
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 20,
  parameters: {
    parameters: FAL_SEEDREAM_IMAGE_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Seedream 4.5 on Replicate — inactive standby; activate later to switch off fal.
 * https://replicate.com/bytedance/seedream-4.5
 */
export const SEEDREAM_4_5_REPLICATE_MODEL: Model = {
  id: 'model-seedream-4.5-replicate',
  identifier: MODEL_IDENTIFIERS.BYTEDANCE_SEEDREAM_4_5,
  name: 'Seedream 4.5',
  description:
    'Seedream 4.5 on Replicate: text-to-image and multi-reference image editing with up to 4K output.',
  type: 'image',
  provider: 'replicate',
  is_active: false,
  model_cost: 20,
  parameters: {
    parameters: SEEDREAM_4_5_REPLICATE_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Seedream 5.0 lite - ByteDance image model with reasoning and 3K output
 */
export const SEEDREAM_5_LITE_MODEL: Model = {
  id: 'model-seedream-5-lite',
  identifier: MODEL_IDENTIFIERS.BYTEDANCE_SEEDREAM_5_LITE,
  name: 'Seedream 5.0 Lite',
  description:
    'Seedream 5.0 Lite on fal: fast reasoning-heavy text-to-image and multi-reference editing up to 3K. Safety checker is disabled by default.',
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 20,
  parameters: {
    parameters: FAL_SEEDREAM_IMAGE_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Seedream 5.0 Pro - ByteDance flagship image model with multilingual text and precision editing
 */
export const SEEDREAM_5_PRO_MODEL: Model = {
  id: 'model-seedream-5-pro',
  identifier: MODEL_IDENTIFIERS.BYTEDANCE_SEEDREAM_5_PRO,
  name: 'Seedream 5.0',
  description:
    'Seedream 5.0 Pro on fal: production-grade text-to-image and multi-reference editing with native multilingual text, layer separation, and up to 2K output. Safety checker is disabled by default.',
  type: 'image',
  provider: 'fal',
  is_active: true,
  model_cost: 30,
  parameters: {
    parameters: FAL_SEEDREAM_PRO_IMAGE_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

/**
 * Z-Image Turbo - Fast 6B text-to-image (Tongyi-MAI)
 */
export const Z_IMAGE_TURBO_MODEL: Model = {
  id: 'model-z-image-turbo',
  identifier: MODEL_IDENTIFIERS.PRUNAAI_Z_IMAGE_TURBO,
  name: 'Z-Image Turbo',
  description: 'Super fast text-to-image model of 6B parameters developed by Tongyi-MAI',
  type: 'image',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.005,
  parameters: {
    parameters: Z_IMAGE_TURBO_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

export const GOOGLE_GEMINI_3_1_FLASH_TTS_MODEL: Model = {
  id: 'model-google-gemini-3.1-flash-tts',
  identifier: MODEL_IDENTIFIERS.GOOGLE_GEMINI_3_1_FLASH_TTS,
  name: 'Gemini 3.1 Flash TTS',
  description:
    "Google's fast, expressive text-to-speech model with style prompting and inline delivery tags",
  type: 'audio',
  provider: 'replicate',
  is_active: true,
  model_cost: 0.005,
  parameters: {
    parameters: GOOGLE_GEMINI_3_1_FLASH_TTS_PARAMS,
  },
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

// ============================================================================
// MODEL COLLECTIONS
// ============================================================================

/**
 * All available models organized by type
 */
export const IMAGE_MODELS = [
  ...LATEST_IMAGE_MODELS,
  GOOGLE_NANO_BANANA_MODEL,
  NANO_BANANA_PRO_MODEL,
  NANO_BANANA_2_LITE_MODEL,
  GPT_IMAGE_1_5_MODEL,
  GPT_IMAGE_25_FLARE_MODEL,
  GPT_IMAGE_25_SUNBURST_MODEL,
  FAL_WAN_27_IMAGE_MODEL,
  FAL_WAN_27_PRO_IMAGE_MODEL,
  SEEDREAM_4_5_MODEL,
  SEEDREAM_4_5_REPLICATE_MODEL,
  SEEDREAM_5_LITE_MODEL,
  SEEDREAM_5_PRO_MODEL,
  Z_IMAGE_TURBO_MODEL,
  FLUX_KONTEXT_FAST_MODEL,
  GROK_IMAGINE_IMAGE_2_MODEL,
  GROK_IMAGINE_IMAGE_QUALITY_MODEL,
  GROK_IMAGINE_MODEL,
] as const;

export const VIDEO_MODELS = [
  ...LATEST_VIDEO_MODELS,
  KLING_V2_6_MODEL,
  KLING_V3_MOTION_MODEL,
  KLING_V2_6_PRO_MODEL,
  KLING_V3_VIDEO_MODEL,
  KLING_V3_OMNI_VIDEO_MODEL,
  FABRIC_1_0_MODEL,
  HAILUO_2_3_FAST_MODEL,
  VEO_3_1_FAST_MODEL,
  SEEDANCE_2_0_VIDEO_MODEL,
  SEEDANCE_2_0_MINI_VIDEO_MODEL,
  SEEDANCE_2_5_VIDEO_MODEL,
  HAPPY_HORSE_VIDEO_MODEL,
  GEMINI_OMNI_FLASH_VIDEO_MODEL,
  MINIMAX_H3_VIDEO_MODEL,
  MINIMAX_H3_HIGHSPEED_VIDEO_MODEL,
  MINIMAX_H3_LITE_VIDEO_MODEL,
  MINIMAX_H3_REPLICATE_VIDEO_MODEL,
  P_VIDEO_MODEL,
  P_VIDEO_2_MODEL,
] as const;

export const AUDIO_MODELS = [GOOGLE_GEMINI_3_1_FLASH_TTS_MODEL] as const;

/**
 * All available models in a single array
 */
export const ALL_MODELS = [
  ...IMAGE_MODELS,
  ...VIDEO_MODELS,
  ...AUDIO_MODELS,
] as const;

// Fix identifiers in collections
const IMAGE_MODELS_FIXED = [
  ...LATEST_IMAGE_MODELS,
  GOOGLE_NANO_BANANA_MODEL,
  NANO_BANANA_PRO_MODEL,
  NANO_BANANA_2_LITE_MODEL,
  GPT_IMAGE_1_5_MODEL,
  GPT_IMAGE_25_FLARE_MODEL,
  GPT_IMAGE_25_SUNBURST_MODEL,
  FAL_WAN_27_IMAGE_MODEL,
  FAL_WAN_27_PRO_IMAGE_MODEL,
  SEEDREAM_4_5_MODEL,
  SEEDREAM_4_5_REPLICATE_MODEL,
  SEEDREAM_5_LITE_MODEL,
  SEEDREAM_5_PRO_MODEL,
  Z_IMAGE_TURBO_MODEL,
  FLUX_KONTEXT_FAST_MODEL,
  GROK_IMAGINE_IMAGE_2_MODEL,
  GROK_IMAGINE_IMAGE_QUALITY_MODEL,
  GROK_IMAGINE_MODEL,
] as const;

const VIDEO_MODELS_FIXED = [
  ...LATEST_VIDEO_MODELS,
  KLING_V2_6_MODEL,
  KLING_V3_MOTION_MODEL,
  KLING_V2_6_PRO_MODEL,
  KLING_V3_VIDEO_MODEL,
  KLING_V3_OMNI_VIDEO_MODEL,
  FABRIC_1_0_MODEL,
  HAILUO_2_3_FAST_MODEL,
  VEO_3_1_FAST_MODEL,
  SEEDANCE_2_0_VIDEO_MODEL,
  SEEDANCE_2_0_MINI_VIDEO_MODEL,
  SEEDANCE_2_5_VIDEO_MODEL,
  HAPPY_HORSE_VIDEO_MODEL,
  GEMINI_OMNI_FLASH_VIDEO_MODEL,
  MINIMAX_H3_VIDEO_MODEL,
  MINIMAX_H3_HIGHSPEED_VIDEO_MODEL,
  MINIMAX_H3_LITE_VIDEO_MODEL,
  MINIMAX_H3_REPLICATE_VIDEO_MODEL,
  P_VIDEO_MODEL,
  P_VIDEO_2_MODEL,
] as const;

const ALL_MODELS_FIXED = [
  ...IMAGE_MODELS_FIXED,
  ...VIDEO_MODELS_FIXED,
  ...AUDIO_MODELS,
] as const;

// Export corrected collections
export { IMAGE_MODELS_FIXED as IMAGE_MODELS_ALL };
export { VIDEO_MODELS_FIXED as VIDEO_MODELS_ALL };
export { ALL_MODELS_FIXED as ALL_MODELS_LIST };

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Get a model by its identifier (prefers the active provider row when duplicates exist)
 */
export function getModelByIdentifier(identifier: string): Model | undefined {
  const matches = ALL_MODELS_FIXED.filter((model: Model) => model.identifier === identifier);
  return matches.find((model) => model.is_active) ?? matches[0];
}

/**
 * Get all models of a specific type
 */
export function getModelsByType(type: ModelType): Model[] {
  return ALL_MODELS_FIXED.filter((model: Model) => model.type === type);
}

/**
 * Get all active models
 */
export function getActiveModels(): Model[] {
  return ALL_MODELS_FIXED.filter((model: Model) => model.is_active);
}

/**
 * Get all active models of a specific type
 */
export function getActiveModelsByType(type: ModelType): Model[] {
  return ALL_MODELS_FIXED.filter((model: Model) => model.type === type && model.is_active);
}

/**
 * Get parameters for a specific model
 */
export function getModelParameters(identifier: string): ParameterDefinition[] {
  const model = getModelByIdentifier(identifier);
  if (!model || !model.parameters) {
    return [];
  }
  return model.parameters.parameters || [];
}

/**
 * Get a specific parameter definition from a model
 */
export function getParameterDefinition(
  modelIdentifier: string,
  parameterName: string
): ParameterDefinition | undefined {
  const parameters = getModelParameters(modelIdentifier);
  return parameters.find(p => p.name === parameterName);
}

/**
 * Get default parameter values for a model as a record
 */
export function getModelDefaultParameters(identifier: string): Record<string, unknown> {
  const parameters = getModelParameters(identifier);
  const defaults: Record<string, unknown> = {};
  
  parameters.forEach(param => {
    if (param.default !== undefined && param.default !== null) {
      defaults[param.name] = param.default;
    }
  });
  
  return defaults;
}

/**
 * Check if a model exists and is active
 */
export function isModelActive(identifier: string): boolean {
  const model = getModelByIdentifier(identifier);
  return model ? model.is_active : false;
}

/**
 * Get the cost of using a model
 */
export function getModelCost(identifier: string): number {
  const model = getModelByIdentifier(identifier);
  return model ? model.model_cost : 0;
}
