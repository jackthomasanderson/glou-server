'use client';
import React, { useRef, useState } from 'react';
import { LoadingRegion } from '@/components/ui/LoadingRegion';
import { Button, Input, Tooltip } from '@heroui/react';
import { ACCESSIBLE_POPOVER } from '@/components/ui/accessiblePopover';
import { Camera, Link2, Trash2, Check, X, Loader2, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ImagePickerButton, ImageResult } from './ImagePicker';
import { InventoryCategory } from '@/lib/inventory/types';
import { getCategoryPlaceholderSolid } from '@/lib/analytics/categoryColors';
import { searchClient } from '@/lib/search/client';
import { downscaleImage } from '@/lib/image-resize';
import { notifyError } from '@/lib/toast';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { PHONE_TARGET } from '@/components/ui/touchTarget';


interface ItemImageSectionProps {
  photoUrl: string;
  onPhotoChange: (url: string) => void;
  category: InventoryCategory;
  autoSearchQuery?: string;
  preloadedResults?: ImageResult[];
  isAutoLoading?: boolean;
  /** #862: a photo found for the item, shown until accepted or dismissed. */
  suggestion?: PhotoSuggestion;
}

export interface PhotoSuggestion {
  image: ImageResult;
  hasMore: boolean;
  onNext: () => void;
  onDismiss: () => void;
}

type Mode = 'idle' | 'url';

/** #645: the API codes a member can act on; any other failure gets the generic message. */
const PHOTO_ERROR_KEYS: Record<string, string> = {
  FILE_TOO_LARGE: 'itemImage.errors.tooLarge',
  IMAGE_TOO_LARGE: 'itemImage.errors.tooLarge',
  INVALID_FILE_TYPE: 'itemImage.errors.unsupportedType',
  INVALID_IMAGE_TYPE: 'itemImage.errors.unsupportedType',
  IMAGE_DAMAGED: 'itemImage.errors.damaged',
  INVALID_URL: 'itemImage.errors.invalidUrl',
  FETCH_FAILED: 'itemImage.errors.fetchFailed',
};

function photoErrorKey(err: unknown): string {
  return (err instanceof Error && PHOTO_ERROR_KEYS[err.message]) || 'itemImage.errors.failed';
}

export function ItemImageSection({
  photoUrl,
  onPhotoChange,
  category,
  autoSearchQuery = '',
  preloadedResults,
  isAutoLoading = false,
  suggestion,
}: ItemImageSectionProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [urlInput, setUrlInput] = useState('');
  const [saving, setSaving] = useState(false);

  /**
   * Stores a photo with the overlay up. Whatever goes wrong (refusal, non-JSON
   * answer, network or timeout), the overlay goes away, the member is told why
   * and the current photo stays (#645).
   */
  const savePhoto = async (save: () => Promise<string | null>): Promise<boolean> => {
    setSaving(true);
    let local: string | null = null;
    try {
      local = await save();
    } catch (err) {
      notifyError(photoErrorKey(err), undefined, err);
      return false;
    } finally {
      setSaving(false);
    }
    if (!local) {
      notifyError(photoErrorKey(null));
      return false;
    }
    onPhotoChange(local);
    return true;
  };

  const handleUrlConfirm = async () => {
    const url = urlInput.trim();
    if (!url) return;
    if (await savePhoto(() => searchClient.saveImageFromUrl(url))) { setMode('idle'); setUrlInput(''); }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    // #494: a phone photo is downscaled before upload (thumbnails are 120 px).
    await savePhoto(async () => searchClient.uploadImage(await downscaleImage(file)));
  };

  const isLocal = photoUrl.startsWith('/uploads/');
  const hasPhoto = Boolean(photoUrl);
  const offered = !hasPhoto && !saving && !isAutoLoading ? suggestion : undefined;

  // Stored as a photo picked from the search is; one that cannot be is passed over.
  // The suggestion is captured: the name may change while it is stored.
  const acceptSuggestion = async (accepted: PhotoSuggestion) => {
    if (!(await savePhoto(() => searchClient.saveImageFromUrl(accepted.image.url)))) accepted.onNext();
  };

  return (
    <div>
      {/* ── Preview area ──────────────────────────────────────── */}
      <div
        className="relative w-full rounded-xl overflow-hidden border border-default-200 flex items-center justify-center mb-3"
        style={{
          aspectRatio: '3 / 4',
          backgroundColor: hasPhoto ? undefined : getCategoryPlaceholderSolid(category),
        }}
      >
        {(saving || isAutoLoading) && (
          <LoadingRegion className="absolute inset-0 z-20 flex items-center justify-center bg-black/35">
            <Loader2 size={28} aria-hidden="true" className="animate-spin text-white" />
          </LoadingRegion>
        )}

        {hasPhoto ? (
          <img loading="lazy" decoding="async"
            src={photoUrl}
            alt=""
            className="w-full h-full object-contain"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        ) : offered ? (
          <img loading="lazy" decoding="async"
            key={offered.image.thumb}
            src={offered.image.thumb}
            alt={offered.image.title}
            className="w-full h-full object-contain"
            onError={offered.onNext}
          />
        ) : (
          <CategoryIcon category={category} size={40} className="opacity-30 text-white" />
        )}

        {offered && (
          <span className="absolute bottom-2 left-2 bg-black/45 text-white px-1.5 py-0.5 rounded text-xs">
            {t('itemImage.suggestion.badge')}
          </span>
        )}

        {hasPhoto && !saving && !isAutoLoading && (
          <Tooltip {...ACCESSIBLE_POPOVER} content={t('itemImage.remove')} delay={500}>
            <Button
              isIconOnly
              size="sm"
              onPress={() => onPhotoChange('')}
              className="absolute top-2 right-2 bg-black/45 text-white hover:bg-black/65 min-w-unit-7 w-7 h-7"
              aria-label={t('itemImage.remove')}
            >
              <Trash2 size={14} />
            </Button>
          </Tooltip>
        )}

        {hasPhoto && isLocal && !saving && !isAutoLoading && (
          <span className="absolute bottom-2 left-2 bg-black/45 text-white px-1.5 py-0.5 rounded text-xs">
            {t('itemImage.savedLocally')}
          </span>
        )}
      </div>

      {/* ── Photo suggestion (#862) ──────────────────────────── */}
      {/* Always present, so screen readers announce a suggestion as it appears. */}
      <div aria-live="polite">
        {offered && (
          <div role="group" aria-label={t('itemImage.suggestion.question')} className="mb-3 flex flex-col items-center gap-1.5">
            <p className="text-xs text-foreground-500 text-center">{t('itemImage.suggestion.question')}</p>
            <div className="flex items-center justify-center gap-1">
              <Button
                size="sm"
                color="primary"
                variant="flat"
                startContent={<Check size={14} />}
                onPress={() => acceptSuggestion(offered)}
              >
                {t('itemImage.suggestion.use')}
              </Button>
              {offered.hasMore && (
                <Tooltip {...ACCESSIBLE_POPOVER} content={t('itemImage.suggestion.another')} delay={500}>
                  <Button isIconOnly size="sm" variant="light" onPress={offered.onNext} aria-label={t('itemImage.suggestion.another')} className={PHONE_TARGET}>
                    <RefreshCw size={14} />
                  </Button>
                </Tooltip>
              )}
              <Tooltip {...ACCESSIBLE_POPOVER} content={t('itemImage.suggestion.dismiss')} delay={500}>
                <Button isIconOnly size="sm" variant="light" onPress={offered.onDismiss} aria-label={t('itemImage.suggestion.dismiss')} className={PHONE_TARGET}>
                  <X size={14} />
                </Button>
              </Tooltip>
            </div>
          </div>
        )}
      </div>

      {/* ── URL input mode ───────────────────────────────────── */}
      {mode === 'url' && (
        <div className="mb-3">
          <Input
            autoFocus
            fullWidth
            size="sm"
            aria-label={t('itemImage.urlPlaceholder')}
            placeholder={t('itemImage.urlPlaceholder')}
            value={urlInput}
            onValueChange={setUrlInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleUrlConfirm();
              if (e.key === 'Escape') { setMode('idle'); setUrlInput(''); }
            }}
            endContent={
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label={t('actions.confirm')}
                  onClick={handleUrlConfirm}
                  disabled={!urlInput.trim()}
                  className="p-1.5 text-success disabled:opacity-40 hover:opacity-70"
                >
                  <Check size={14} />
                </button>
                <button
                  type="button"
                  aria-label={t('actions.cancel')}
                  onClick={() => { setMode('idle'); setUrlInput(''); }}
                  className="p-1.5 text-foreground-500 hover:opacity-70"
                >
                  <X size={14} />
                </button>
              </div>
            }
          />
        </div>
      )}

      {/* ── Action buttons ───────────────────────────────────── */}
      {mode === 'idle' && (
        <div className="flex items-center justify-center gap-1">
          <ImagePickerButton
            initialQuery={autoSearchQuery}
            preloadedResults={preloadedResults}
            onSelect={onPhotoChange}
          />
          <Tooltip {...ACCESSIBLE_POPOVER} content={t('itemImage.pasteUrl')} delay={500}>
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={() => setMode('url')}
              aria-label={t('itemImage.pasteUrl')}
              className={PHONE_TARGET}
            >
              <Link2 size={16} />
            </Button>
          </Tooltip>
          <Tooltip {...ACCESSIBLE_POPOVER} content={t('itemImage.upload')} delay={500}>
            <Button
              isIconOnly
              size="sm"
              variant="light"
              onPress={() => fileInputRef.current?.click()}
              aria-label={t('itemImage.upload')}
              className={PHONE_TARGET}
            >
              <Camera size={16} />
            </Button>
          </Tooltip>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  );
}
