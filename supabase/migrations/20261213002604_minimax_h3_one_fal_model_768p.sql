-- MiniMax H3 stays one fal catalog model. Attachments choose text / frames / reference.
-- Replicate H3 is stored inactive. Default resolution is 768P.

UPDATE public.models
SET
  name = 'MiniMax H3',
  description = 'MiniMax H3 on fal: text-to-video, first/last frame, or reference-to-video with images, clips, and audio.',
  provider = 'fal',
  is_active = true,
  model_cost = 40,
  model_cost_per_second = 8.00,
  parameters = '{
    "parameters": [
      {
        "name": "enable_prompt_expansion",
        "type": "boolean",
        "label": "Prompt expansion",
        "description": "Expand the prompt with a vision language model before generation",
        "required": false,
        "default": true,
        "ui_type": "switch"
      },
      {
        "name": "image",
        "type": "string",
        "label": "Start Frame",
        "description": "Optional first frame for image-to-video. Disabled when reference images are attached.",
        "required": false,
        "default": null,
        "ui_type": "text"
      },
      {
        "name": "last_frame_image",
        "type": "string",
        "label": "Last Frame",
        "description": "Optional last frame for first-to-last generation. Ignored in reference-to-video mode.",
        "required": false,
        "default": null,
        "ui_type": "text"
      },
      {
        "name": "duration",
        "type": "number",
        "label": "Duration",
        "description": "Video duration in seconds",
        "required": false,
        "default": 5,
        "enum": [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        "ui_type": "select"
      },
      {
        "name": "resolution",
        "type": "string",
        "label": "Resolution",
        "description": "480P and 768P are native; 2K and 4K upscale a 768P base.",
        "required": false,
        "default": "768P",
        "enum": ["480P", "768P", "2K", "4K"],
        "ui_type": "select",
        "affects_pricing": true
      },
      {
        "name": "aspect_ratio",
        "type": "string",
        "label": "Aspect Ratio",
        "description": "Used for text-to-video and reference-to-video. Image-to-video follows the start frame.",
        "required": false,
        "default": "16:9",
        "enum": ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"],
        "ui_type": "select"
      }
    ]
  }'::jsonb,
  pricing_config = '{
    "strategy": "per_second",
    "defaultCreditsPerSecond": 8,
    "tiers": [
      { "match": { "resolution": "480P" }, "creditsPerSecond": 5 },
      { "match": { "resolution": "768P" }, "creditsPerSecond": 8 },
      { "match": { "resolution": "2K" }, "creditsPerSecond": 13 },
      { "match": { "resolution": "4K" }, "creditsPerSecond": 16 }
    ]
  }'::jsonb,
  updated_at = now()
WHERE identifier = 'minimax/h3' AND provider = 'fal';

INSERT INTO public.models (
  identifier,
  name,
  description,
  type,
  provider,
  is_active,
  model_cost,
  model_cost_per_second,
  parameters,
  aspect_ratios,
  default_aspect_ratio,
  supports_reference_image,
  supports_reference_video,
  supports_reference_audio,
  supports_first_frame,
  supports_last_frame,
  duration_options,
  max_images
) VALUES (
  'minimax/h3-replicate',
  'MiniMax H3 (Replicate)',
  'MiniMax H3 on Replicate. Kept inactive; generation uses fal MiniMax H3 instead.',
  'video',
  'replicate',
  false,
  40,
  8.00,
  '{
    "parameters": [
      {
        "name": "first_frame_image",
        "type": "string",
        "label": "First Frame",
        "required": false,
        "default": null,
        "ui_type": "text"
      },
      {
        "name": "last_frame_image",
        "type": "string",
        "label": "Last Frame",
        "required": false,
        "default": null,
        "ui_type": "text"
      },
      {
        "name": "duration",
        "type": "number",
        "label": "Duration",
        "required": false,
        "default": 5,
        "enum": [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        "ui_type": "select"
      },
      {
        "name": "resolution",
        "type": "string",
        "label": "Resolution",
        "required": false,
        "default": "768P",
        "enum": ["768P", "2K"],
        "ui_type": "select",
        "affects_pricing": true
      },
      {
        "name": "ratio",
        "type": "string",
        "label": "Aspect Ratio",
        "required": false,
        "default": "16:9",
        "enum": ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
        "ui_type": "select"
      }
    ]
  }'::jsonb,
  ARRAY['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  '16:9',
  true,
  true,
  true,
  true,
  true,
  ARRAY[4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  9
)
ON CONFLICT (identifier, provider) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  provider = EXCLUDED.provider,
  is_active = false,
  updated_at = now();
