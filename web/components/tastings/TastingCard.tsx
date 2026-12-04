'use client';
import React from 'react';
import { Card, CardBody, CardFooter, Avatar, Chip, Button, Tooltip, Checkbox } from '@heroui/react';
import { ACCESSIBLE_POPOVER } from '@/components/ui/accessiblePopover';
import { Pencil, Trash2, Star, Wine } from 'lucide-react';
import { TastingNote } from '@/lib/tastings/types';
import { useTranslation } from 'react-i18next';
import { isTastedElsewhere, tastedPhoto, tastedWineTitle } from '@/lib/tastings/onWine';
import { formatDate } from '@/lib/format';
import { guestSignature } from '@/lib/shares/guestSignature';
import { PHONE_TARGET } from '@/components/ui/touchTarget';

interface TastingCardProps {
  note: TastingNote;
  onView: (note: TastingNote) => void;
  onEdit: (note: TastingNote) => void;
  onDelete: (note: TastingNote) => void;
  /**
   * FEAT-113: the journal's selection mode. The card shows a box, and a
   * click on it ticks or unticks the tasting instead of opening it.
   */
  selection?: { isSelected: boolean; onToggle: (note: TastingNote) => void };
}

export function TastingCard({ note, onView, onEdit, onDelete, selection }: TastingCardProps) {
  const { t, i18n } = useTranslation();
  const title = tastedWineTitle(note) ?? t('tastings.noItem');
  const tastedOn = formatDate(note.tastedAt, i18n.language);

  return (
    <Card
      className={[
        'transition-shadow hover:shadow-lg w-full',
        // ux-ui.md §7.3: a selected card (bulk) is outlined and tinted.
        selection && 'border-2 select-none',
        selection && (selection.isSelected ? 'border-primary bg-primary/10' : 'border-transparent'),
      ].filter(Boolean).join(' ')}
      radius="lg"
      data-selected={selection ? String(selection.isSelected) : undefined}
    >
      <CardBody
        className="pb-1 cursor-pointer"
        onClick={(event) => {
          if (!selection) return onView(note);
          // The box toggles by itself (its label is clicked too): not twice.
          if ((event.target as HTMLElement).closest('label, input')) return;
          selection.onToggle(note);
        }}
      >
        {/* Top row: avatar + name/date + rating */}
        <div className="flex justify-between items-start gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            {selection && (
              // A 40 px target (ux-ui.md §5.4), the box itself keyboard-reachable.
              <div className="w-10 h-10 -m-1 shrink-0 flex items-center justify-center">
                <Checkbox
                  isSelected={selection.isSelected}
                  onValueChange={() => selection.onToggle(note)}
                  size="md"
                  aria-label={t('tastings.selection.select', { name: title, date: tastedOn })}
                />
              </div>
            )}
            <Avatar
              src={tastedPhoto(note)}
              fallback={<Wine size={16} />}
              className="w-9 h-9 shrink-0 bg-primary-100 text-primary"
              showFallback
            />
            <div className="min-w-0">
              {/* The whole title, over several lines if needed: an ellipsis hid which wine it was (recette n°5 ter of #847). */}
              <p className="font-bold text-sm break-words" data-testid="tasting-card-title">
                {title}
              </p>
              <p className="text-xs text-foreground-500">
                {tastedOn}
                {note.context ? ` · ${note.context}` : ''}
                {isTastedElsewhere(note) ? ` · ${t('familyDrawer.tastings.elsewhere')}` : ''}
                {note.guestName != null ? ` · ${guestSignature(note.guestName, t)}` : ''}
              </p>
            </div>
          </div>

          {/* Read-only star rating */}
          {note.rating != null && (
            <div className="flex items-center shrink-0">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  size={14}
                  className={note.rating! >= star ? 'text-warning' : 'text-default-200'}
                  fill={note.rating! >= star ? 'currentColor' : 'none'}
                />
              ))}
            </div>
          )}
        </div>

        {/* Notes (clamped to 3 lines) */}
        {note.notes && (
          <p
            className="text-sm text-foreground-500 mb-2 whitespace-pre-wrap"
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            } as React.CSSProperties}
          >
            {note.notes}
          </p>
        )}

        {/* Readiness + food pairing chips */}
        <div className="flex flex-wrap gap-1.5 mt-1">
          {note.readiness && (
            <Chip
              size="sm"
              variant="flat"
              color={
                note.readiness === 'PERFECT' ? 'success'
                : note.readiness === 'PEAK' ? 'warning'
                : note.readiness === 'PAST' ? 'danger'
                : 'default'
              }
            >
              {t(`tastings.readiness.${note.readiness}`)}
            </Chip>
          )}
          {note.foodPairing && (
            <Chip size="sm" variant="bordered">
              {note.foodPairing}
            </Chip>
          )}
        </div>
      </CardBody>

      <CardFooter className="pt-0 justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('actions.edit')}>
          <Button
            isIconOnly
            size="sm"
            variant="light"
            aria-label={t('actions.edit')}
            onPress={() => onEdit(note)}
            className={PHONE_TARGET}
          >
            <Pencil size={16} />
          </Button>
        </Tooltip>
        <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('actions.delete')}>
          <Button
            isIconOnly
            size="sm"
            variant="light"
            color="danger"
            aria-label={t('actions.delete')}
            onPress={() => onDelete(note)}
            className={PHONE_TARGET}
          >
            <Trash2 size={16} />
          </Button>
        </Tooltip>
      </CardFooter>
    </Card>
  );
}
