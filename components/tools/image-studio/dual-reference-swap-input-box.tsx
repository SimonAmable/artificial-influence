"use client"

import * as React from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { PhotoUpload, type ImageUpload } from "@/components/shared/upload/photo-upload"
import { FilePlus, Plus, ArrowsClockwise } from "@phosphor-icons/react"
import { AnimatePresence, LayoutGroup, motion } from "framer-motion"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { Model } from "@/lib/types/models"
import { ModelIcon } from "@/components/shared/icons/model-icon"
import { estimateStudioToolCredits } from "@/lib/image/studio-tools/estimate-credits"
import {
  DEFAULT_STUDIO_TOOL_OUTPUT_TIER,
  STUDIO_TOOL_OUTPUT_TIERS,
  type StudioToolOutputTier,
} from "@/lib/image/studio-tools/pricing"
import {
  AspectRatioIcon,
  formatAspectRatioLabel,
} from "@/components/shared/selectors/aspect-ratio-selector"
import type { ImageStudioReferenceSlot } from "@/lib/image/studio-tools/types"
import { GenerateShaderButton } from "@/components/tools/influencer/generate-shader-button"
import {
  AnimatedControlItem,
  AnimatedSelectLabel,
  influencerControlIconButtonClassName,
  influencerControlPillClassName,
  influencerControlsPresenceProps,
} from "@/components/tools/influencer/animated-control-item"
import {
  PromptControlMenuContent,
  PromptControlMenuGroup,
  PromptControlMenuItem,
  PromptControlMenuSeparator,
} from "@/components/tools/influencer/prompt-control-menu"
import {
  AssetSelectionModal,
  type AssetSelectionPick,
} from "@/components/shared/modals/asset-selection-modal"

function StudioToolAdditionalInstructionsField({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)

  const syncHeight = React.useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
  }, [])

  React.useLayoutEffect(() => {
    syncHeight()
  }, [syncHeight, value])

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      rows={1}
      placeholder="Optional additional instructions (e.g. smiling with messy hair)"
      className="w-full resize-none overflow-y-auto border-none bg-transparent p-0 text-sm outline-none placeholder:text-muted-foreground max-h-20"
    />
  )
}

const STUDIO_TOOL_ASPECT_RATIOS = [
  "match_input_image",
  "1:1",
  "4:5",
  "3:4",
  "2:3",
  "9:16",
  "5:4",
  "4:3",
  "3:2",
  "16:9",
] as const

const STUDIO_TOOL_TIER_LABELS: Record<StudioToolOutputTier, string> = { "1k": "1K", "4k": "4K" }

export interface DualReferenceSwapInputBoxProps {
  className?: string
  referenceSlots: ImageStudioReferenceSlot[]
  sourceImage?: ImageUpload | null
  sceneImage?: ImageUpload | null
  additionalInstructions?: string
  onAdditionalInstructionsChange?: (value: string) => void
  onSourceImageChange?: (image: ImageUpload | null) => void
  onSceneImageChange?: (image: ImageUpload | null) => void
  onGenerate?: () => void
  isGenerating?: boolean
  selectedModel?: string
  onModelChange?: (modelIdentifier: string) => void
  models?: Model[]
  showModelSelector?: boolean
  allowConcurrent?: boolean
  allowOptionsDuringGeneration?: boolean
  aspectRatio?: string
  onAspectRatioChange?: (aspectRatio: string) => void
  outputTier?: StudioToolOutputTier
  onOutputTierChange?: (tier: StudioToolOutputTier) => void
}

function formatModelName(identifier: string, name: string): string {
  if (name && !name.includes("/")) {
    return name
  }
  const parts = identifier.split("/")
  const shortIdentifier = parts[parts.length - 1]
  return shortIdentifier
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
}

export function DualReferenceSwapInputBox({
  className,
  referenceSlots,
  sourceImage,
  sceneImage,
  additionalInstructions = "",
  onAdditionalInstructionsChange,
  onSourceImageChange,
  onSceneImageChange,
  onGenerate,
  isGenerating = false,
  selectedModel,
  onModelChange,
  models = [],
  showModelSelector = false,
  allowConcurrent = false,
  allowOptionsDuringGeneration = false,
  aspectRatio = "match_input_image",
  onAspectRatioChange,
  outputTier = DEFAULT_STUDIO_TOOL_OUTPUT_TIER,
  onOutputTierChange,
}: DualReferenceSwapInputBoxProps) {
  const sourceInputRef = React.useRef<HTMLInputElement>(null)
  const sceneInputRef = React.useRef<HTMLInputElement>(null)
  const [assetTarget, setAssetTarget] = React.useState<"source" | "scene" | null>(null)

  const sourceSlot = referenceSlots[0]
  const sceneSlot = referenceSlots[1]

  const toolModels = React.useMemo(() => models.filter((m) => m.identifier.startsWith("custom/")), [models])
  const imageModelsOnly = React.useMemo(() => models.filter((m) => !m.identifier.startsWith("custom/")), [models])
  const showModelGroups = toolModels.length > 0 && imageModelsOnly.length > 0

  const isReady = Boolean(sourceImage && sceneImage)
  const hasBothImages = isReady

  const selectedModelObject = React.useMemo(
    () => models.find((m) => m.identifier === selectedModel) ?? null,
    [models, selectedModel],
  )
  const estimatedCredits = React.useMemo(
    () => estimateStudioToolCredits({ outputTier }),
    [outputTier],
  )

  const handleQuickUpload = React.useCallback(
    (target: "source" | "scene", file?: File) => {
      if (!file) return
      const url = URL.createObjectURL(file)
      const payload: ImageUpload = { file, url }
      if (target === "source") {
        onSourceImageChange?.(payload)
        return
      }
      onSceneImageChange?.(payload)
    },
    [onSourceImageChange, onSceneImageChange],
  )

  const handleSwapImages = React.useCallback(() => {
    if (!sourceImage || !sceneImage) return
    onSourceImageChange?.(sceneImage)
    onSceneImageChange?.(sourceImage)
  }, [onSceneImageChange, onSourceImageChange, sceneImage, sourceImage])

  const handleAssetSelect = React.useCallback(
    (pick: AssetSelectionPick) => {
      const image: ImageUpload = { url: pick.url }
      if (assetTarget === "source") {
        onSourceImageChange?.(image)
      } else if (assetTarget === "scene") {
        onSceneImageChange?.(image)
      }
      setAssetTarget(null)
    },
    [assetTarget, onSceneImageChange, onSourceImageChange],
  )

  return (
    <Card
      className={cn(
        "w-full max-w-sm sm:max-w-lg lg:max-w-4xl relative transition-colors bg-background/95 backdrop-blur-sm overflow-visible",
        className,
      )}
    >
      <CardContent className="flex min-w-0 flex-col gap-1.5 p-2">
        <div className="relative grid grid-cols-2 gap-2">
          <PhotoUpload
            value={sourceImage}
            onChange={onSourceImageChange}
            title={sourceSlot?.label ?? "Source"}
            description={sourceSlot?.description}
            minHeight="min-h-[140px] sm:min-h-[160px]"
            maxHeight="max-h-[130px] sm:max-h-[150px]"
            showSourceActions
            enablePaste
            onChooseAsset={() => setAssetTarget("source")}
          />
          <PhotoUpload
            value={sceneImage}
            onChange={onSceneImageChange}
            title={sceneSlot?.label ?? "Scene"}
            description={sceneSlot?.description}
            minHeight="min-h-[140px] sm:min-h-[160px]"
            maxHeight="max-h-[130px] sm:max-h-[150px]"
            showSourceActions
            enablePaste
            onChooseAsset={() => setAssetTarget("scene")}
          />

          <AnimatePresence>
            {hasBothImages && (
              <motion.div
                initial={{ opacity: 0, scale: 0.85, y: 4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.85, y: 4 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={handleSwapImages}
                  className="pointer-events-auto h-8 w-8 rounded-full border-border/80 bg-background/90 shadow-sm backdrop-blur hover:bg-background"
                  aria-label="Swap reference images"
                  title="Swap images"
                >
                  <ArrowsClockwise className="size-4" weight="bold" />
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <StudioToolAdditionalInstructionsField
          value={additionalInstructions}
          onChange={(value) => onAdditionalInstructionsChange?.(value)}
        />

        <LayoutGroup id="studio-tool-controls">
          <div className="flex min-w-0 items-center gap-1">
            <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden scroll-fade-x overlay-scrollbar-x [-webkit-overflow-scrolling:touch]">
              <AnimatedControlItem>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className={influencerControlIconButtonClassName}
                      aria-label="Upload references"
                    >
                      <Plus className="size-3.5" weight="bold" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onClick={() => sourceInputRef.current?.click()}>
                      <FilePlus className="size-4 mr-2" />
                      Upload {sourceSlot?.label ?? "Source"}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => sceneInputRef.current?.click()}>
                      <FilePlus className="size-4 mr-2" />
                      Upload {sceneSlot?.label ?? "Scene"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </AnimatedControlItem>

              <AnimatePresence {...influencerControlsPresenceProps}>
                {showModelSelector ? (
                  <AnimatedControlItem key="model-selector" appear>
                    <Select
                      value={selectedModel || ""}
                      onValueChange={(value) => onModelChange?.(value)}
                      disabled={!allowOptionsDuringGeneration && isGenerating}
                    >
                      <SelectTrigger id="model-select-studio-tool" hideChevron className={influencerControlPillClassName}>
                        <SelectValue placeholder="Select model">
                          {selectedModel && (() => {
                            const model = models.find((m) => m.identifier === selectedModel)
                            return (
                              <div className="flex items-center gap-2">
                                <ModelIcon identifier={selectedModel} size={16} />
                                <AnimatedSelectLabel
                                  value={model ? formatModelName(model.identifier, model.name) : selectedModel}
                                />
                              </div>
                            )
                          })()}
                        </SelectValue>
                      </SelectTrigger>
                      <PromptControlMenuContent className="min-w-[14rem]">
                        {showModelGroups ? (
                          <>
                            <PromptControlMenuGroup label="Tools">
                              {toolModels.map((model) => (
                                <PromptControlMenuItem
                                  key={model.identifier}
                                  value={model.identifier}
                                  icon={<ModelIcon identifier={model.identifier} size={16} />}
                                  label={formatModelName(model.identifier, model.name)}
                                  description={model.description ?? undefined}
                                />
                              ))}
                            </PromptControlMenuGroup>
                            <PromptControlMenuSeparator />
                            <PromptControlMenuGroup label="Models">
                              {imageModelsOnly.map((model) => (
                                <PromptControlMenuItem
                                  key={model.identifier}
                                  value={model.identifier}
                                  icon={<ModelIcon identifier={model.identifier} size={16} />}
                                  label={formatModelName(model.identifier, model.name)}
                                  description={model.description ?? undefined}
                                />
                              ))}
                            </PromptControlMenuGroup>
                          </>
                        ) : (
                          <PromptControlMenuGroup label="Models">
                            {models.map((model) => (
                              <PromptControlMenuItem
                                key={model.identifier}
                                value={model.identifier}
                                icon={<ModelIcon identifier={model.identifier} size={16} />}
                                label={formatModelName(model.identifier, model.name)}
                                description={model.description ?? undefined}
                              />
                            ))}
                          </PromptControlMenuGroup>
                        )}
                      </PromptControlMenuContent>
                    </Select>
                  </AnimatedControlItem>
                ) : null}
              </AnimatePresence>

              <AnimatedControlItem>
                <Select
                  value={aspectRatio}
                  onValueChange={(value) => onAspectRatioChange?.(value)}
                  disabled={!allowOptionsDuringGeneration && isGenerating}
                >
                  <SelectTrigger id="aspect-ratio-select-studio-tool" hideChevron className={influencerControlPillClassName}>
                    <SelectValue placeholder="Aspect ratio">
                      <div className="flex items-center gap-2">
                        <AspectRatioIcon ratio={aspectRatio} />
                        <AnimatedSelectLabel value={formatAspectRatioLabel(aspectRatio)} />
                      </div>
                    </SelectValue>
                  </SelectTrigger>
                  <PromptControlMenuContent className="min-w-[10rem]">
                    <PromptControlMenuGroup label="Aspect ratio">
                      {STUDIO_TOOL_ASPECT_RATIOS.map((ratio) => (
                        <PromptControlMenuItem
                          key={ratio}
                          value={ratio}
                          icon={<AspectRatioIcon ratio={ratio} />}
                          label={formatAspectRatioLabel(ratio)}
                        />
                      ))}
                    </PromptControlMenuGroup>
                  </PromptControlMenuContent>
                </Select>
              </AnimatedControlItem>

              <AnimatedControlItem>
                <Select
                  value={outputTier}
                  onValueChange={(value) => onOutputTierChange?.(value as StudioToolOutputTier)}
                  disabled={!allowOptionsDuringGeneration && isGenerating}
                >
                  <SelectTrigger id="quality-select-studio-tool" hideChevron className={influencerControlPillClassName}>
                    <SelectValue placeholder="Quality">
                      <AnimatedSelectLabel value={STUDIO_TOOL_TIER_LABELS[outputTier]} />
                    </SelectValue>
                  </SelectTrigger>
                  <PromptControlMenuContent className="min-w-[10rem]">
                    <PromptControlMenuGroup label="Quality">
                      {STUDIO_TOOL_OUTPUT_TIERS.map((tier) => (
                        <PromptControlMenuItem
                          key={tier}
                          value={tier}
                          label={STUDIO_TOOL_TIER_LABELS[tier]}
                          description={`${estimateStudioToolCredits({ outputTier: tier })} credits`}
                        />
                      ))}
                    </PromptControlMenuGroup>
                  </PromptControlMenuContent>
                </Select>
              </AnimatedControlItem>
            </div>
            <div className="ml-auto shrink-0">
              <GenerateShaderButton
                layout="icon"
                isReady={isReady}
                isGenerating={isGenerating}
                allowConcurrent={allowConcurrent}
                onGenerate={onGenerate}
                creditCost={estimatedCredits}
              />
            </div>
          </div>
        </LayoutGroup>

        <input
          ref={sourceInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => handleQuickUpload("source", e.target.files?.[0])}
          className="hidden"
        />
        <input
          ref={sceneInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => handleQuickUpload("scene", e.target.files?.[0])}
          className="hidden"
        />
        <AssetSelectionModal
          open={assetTarget !== null}
          onOpenChange={(open) => {
            if (!open) setAssetTarget(null)
          }}
          onSelect={handleAssetSelect}
          allowedAssetTypes={["image"]}
          defaultTab="assets"
        />
      </CardContent>
    </Card>
  )
}
