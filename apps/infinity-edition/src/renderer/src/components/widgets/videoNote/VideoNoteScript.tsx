// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VideoNoteScript — the script review of VideoNote (doc 245 §7.1): scene by
 * scene, the person changes a text, a type, or removes a scene, and sees each
 * count against main's limit as they type. What is over a limit is drawn in
 * the danger colour on the field itself; the panel lists the reasons and keeps
 * « Make the video » off until none is left.
 *
 * Multi-line fields keep their raw lines while the person types (an empty
 * line is a line being written); `scriptToSend` drops the empty ones.
 *
 * @module widgets/videoNote/VideoNoteScript
 */
import { X } from 'lucide-react';
import {
  charCount, cleanLines, cleanText, hasItems, LIMITS, SCENE_TYPES, totalSay, withType,
  type Problem, type Scene, type SceneType, type VideoNoteScript,
} from './videoNoteModel';

type T = (key: string, params?: Record<string, string | number>) => string;

interface Props {
  script: VideoNoteScript;
  problems: readonly Problem[];
  linksDropped: readonly string[];
  /** What the notes offer, by name: an image or a links scene picks from these (main refuses any other). */
  offer: { images: readonly string[]; links: readonly string[] };
  disabled: boolean;
  t: T;
  onChange: (script: VideoNoteScript) => void;
}

function Count({ n, limit }: { n: number; limit: number }) {
  return <span className={`vn-count${n > limit ? ' vn-over' : ''}`}>{n}/{limit}</span>;
}

function TextField({ label, value, limit, disabled, onChange }: { label: string; value: string | undefined; limit: number; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <label className="vn-field">
      <span className="vn-lab">{label}</span>
      <input type="text" value={value ?? ''} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.value)} />
      <Count n={charCount(cleanText(value))} limit={limit} />
    </label>
  );
}

function LinesField({ label, lines, disabled, onChange, itemLimit }: { label: string; lines: readonly string[] | undefined; disabled: boolean; onChange: (v: string[]) => void; itemLimit?: number }) {
  const kept = cleanLines(lines);
  const longest = kept.reduce((n, l) => Math.max(n, charCount(l)), 0);
  return (
    <label className="vn-field">
      <span className="vn-lab">{label}</span>
      <textarea rows={Math.max(3, (lines?.length ?? 0) + 1)} value={(lines ?? []).join('\n')} disabled={disabled} aria-label={label}
        onChange={(e) => onChange(e.target.value.split('\n'))} />
      {itemLimit !== undefined && (
        <span className="vn-row" style={{ justifyContent: 'flex-end' }}>
          <span className={`vn-count${kept.length < LIMITS.minItems || kept.length > LIMITS.maxItems ? ' vn-over' : ''}`}>
            {kept.length} · {LIMITS.minItems}–{LIMITS.maxItems}
          </span>
          <Count n={longest} limit={itemLimit} />
        </span>
      )}
    </label>
  );
}

/**
 * The script review of VideoNote: the person edits each scene and sees each field's count against main's limit.
 * A scene that a problem names gets the `vn-bad` class. The panel lists the reasons.
 */
export default function VideoNoteScriptEditor({ script, problems, linksDropped, offer, disabled, t, onChange }: Props) {
  const setScene = (i: number, next: Scene) => onChange({ ...script, scenes: script.scenes.map((s, k) => (k === i ? next : s)) });
  const removeScene = (i: number) => onChange({ ...script, scenes: script.scenes.filter((_, k) => k !== i) });
  const badScenes = new Set(problems.flatMap((p) => ('scene' in p && typeof p.scene === 'number' ? [p.scene] : [])));
  const say = totalSay(script);
  const f = (key: string) => t(`videoNote.field.${key}`);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="vn-row" style={{ alignItems: 'flex-end' }}>
        <div className="vn-grow">
          <TextField label={t('videoNote.review.titleField')} value={script.title} limit={LIMITS.title} disabled={disabled}
            onChange={(v) => onChange({ ...script, title: v })} />
        </div>
        <span className={`vn-facts${say > LIMITS.totalSay ? ' vn-error' : ''}`} style={{ paddingBottom: 18 }}>
          {t('videoNote.review.sayTotal', { count: say, limit: LIMITS.totalSay })}
        </span>
      </div>
      {linksDropped.length > 0 && (
        <div className="vn-muted">{t('videoNote.review.linksDropped', { names: linksDropped.join(', ') })}</div>
      )}
      <div className="vn-scenes">
        {script.scenes.map((s, i) => (
          <div key={i} className={`vn-scene${badScenes.has(i) ? ' vn-bad' : ''}`} data-testid={`vn-scene-${i}`}>
            <div className="vn-row">
              <span className="vn-lab">{t('videoNote.review.scene', { n: i + 1 })}</span>
              <select className="vn-grow" value={s.type} disabled={disabled} aria-label={t('videoNote.review.type')}
                onChange={(e) => setScene(i, withType(s, e.target.value as SceneType))}>
                {SCENE_TYPES.map((type) => (
                  <option key={type} value={type}
                    disabled={type !== s.type && ((type === 'image' && offer.images.length === 0) || (type === 'links' && offer.links.length === 0))}>
                    {t(`videoNote.sceneType.${type}`)}
                  </option>
                ))}
              </select>
              <button type="button" className="vn-icon" disabled={disabled} onClick={() => removeScene(i)}
                aria-label={t('videoNote.review.remove')} title={t('videoNote.review.remove')}>
                <X size={14} />
              </button>
            </div>
            <TextField label={f('kicker')} value={s.kicker} limit={LIMITS.kicker} disabled={disabled} onChange={(v) => setScene(i, { ...s, kicker: v })} />
            <TextField label={f('headline')} value={s.headline} limit={LIMITS.headline} disabled={disabled} onChange={(v) => setScene(i, { ...s, headline: v })} />
            <label className="vn-field">
              <span className="vn-lab">{f('say')}</span>
              <textarea rows={3} value={s.say} disabled={disabled} aria-label={f('say')} onChange={(e) => setScene(i, { ...s, say: e.target.value })} />
              <Count n={charCount(cleanText(s.say))} limit={LIMITS.say} />
            </label>
            {hasItems(s.type) && (
              <LinesField label={f('items')} lines={s.items} disabled={disabled} itemLimit={LIMITS.item} onChange={(v) => setScene(i, { ...s, items: v })} />
            )}
            {s.type === 'figure' && (
              <div className="vn-row" style={{ alignItems: 'flex-start' }}>
                <div style={{ flex: '0 1 140px', minWidth: 0 }}>
                  <TextField label={f('figureValue')} value={s.figure?.value} limit={LIMITS.figureValue} disabled={disabled}
                    onChange={(v) => setScene(i, { ...s, figure: { value: v, label: s.figure?.label ?? '' } })} />
                </div>
                <div className="vn-grow">
                  <TextField label={f('figureLabel')} value={s.figure?.label} limit={LIMITS.figureLabel} disabled={disabled}
                    onChange={(v) => setScene(i, { ...s, figure: { value: s.figure?.value ?? '', label: v } })} />
                </div>
              </div>
            )}
            {s.type === 'image' && (
              <label className="vn-field">
                <span className="vn-lab">{f('image')}</span>
                <select value={s.image ?? ''} disabled={disabled} aria-label={f('image')} onChange={(e) => setScene(i, { ...s, image: e.target.value })}>
                  {/* A name the model wrote that the notes do not hold stays visible, so the problem list can name it. */}
                  {s.image && !offer.images.includes(s.image) && <option value={s.image}>{s.image}</option>}
                  {!s.image && <option value="" />}
                  {offer.images.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
            )}
            {s.type === 'links' && (
              <div className="vn-field" role="group" aria-label={f('links')}>
                <span className="vn-lab">{f('links')}</span>
                <div className="vn-row" style={{ flexWrap: 'wrap' }}>
                  {[...new Set([...offer.links, ...(s.links ?? [])])].map((name) => {
                    const on = (s.links ?? []).includes(name);
                    return (
                      <button key={name} type="button" className={on ? 'chosen' : undefined} aria-pressed={on} disabled={disabled}
                        onClick={() => setScene(i, { ...s, links: on ? (s.links ?? []).filter((l) => l !== name) : [...(s.links ?? []), name] })}>
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
