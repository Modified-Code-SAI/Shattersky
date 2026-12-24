/**
 * Theatrical Portrait-Backed Story Cutscene Overlay for The Shattered Crown Saga.
 *
 * Anchored to the bottom-third of the viewport so the live 3D sky-island
 * diorama breathes unobstructed above it. Supports instant advance (Click /
 * Space / Enter), 1-click Skip (Esc), keyboard navigation, and instant full
 * text display under `prefers-reduced-motion`.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { STORY_SPEAKERS, type StoryScene } from '../game/story.ts';
import { BIOMES } from '../render/biomes.ts';
import { CornerFiligree } from './Filigree.tsx';
import { portraitOf } from './portraits.ts';

const MOOD_LABELS: Readonly<Record<string, string>> = {
  calm: 'Council',
  determined: 'Resolve',
  warning: 'Alert',
  triumph: 'Victory',
  defiant: 'Challenge',
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function StoryDialogue({
  scene,
  onComplete,
  onTickSound,
}: {
  scene: StoryScene;
  onComplete: () => void;
  onTickSound?: () => void;
}) {
  const [lineIndex, setLineIndex] = useState(0);
  const [revealedChars, setRevealedChars] = useState(0);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | null>(null);

  const lines = scene.lines;
  const line = lines[lineIndex] ?? lines[0];
  const fullText = line?.text ?? '';
  const reduced = prefersReducedMotion();
  const isTyping = !reduced && revealedChars < fullText.length;
  const isLastLine = lineIndex >= lines.length - 1;

  const stopTypingTimer = (): void => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  // Reset when scene changes.
  useEffect(() => {
    stopTypingTimer();
    setLineIndex(0);
    setRevealedChars(prefersReducedMotion() ? 9999 : 0);
  }, [scene.id]);

  // Smooth rapid text reveal (instant when reduced motion is enabled).
  useEffect(() => {
    stopTypingTimer();
    if (reduced) {
      setRevealedChars(fullText.length);
      return;
    }
    setRevealedChars(0);
    let count = 0;
    timerRef.current = window.setInterval(() => {
      count += 3;
      if (count >= fullText.length) {
        setRevealedChars(fullText.length);
        stopTypingTimer();
      } else {
        setRevealedChars(count);
      }
    }, 18);
    return () => stopTypingTimer();
  }, [scene.id, lineIndex, fullText, reduced]);

  const advance = (): void => {
    if (isTyping) {
      stopTypingTimer();
      setRevealedChars(fullText.length);
      return;
    }
    onTickSound?.();
    if (isLastLine) {
      onComplete();
    } else {
      setLineIndex((idx) => Math.min(lines.length - 1, idx + 1));
    }
  };

  const stepBack = (): void => {
    if (lineIndex <= 0) return;
    stopTypingTimer();
    onTickSound?.();
    setLineIndex((idx) => Math.max(0, idx - 1));
  };

  useEffect(() => {
    nextBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onComplete();
      } else if (event.key === 'ArrowLeft' || event.key === 'Backspace') {
        event.preventDefault();
        event.stopPropagation();
        stepBack();
      } else if (event.key === ' ' || event.key === 'Enter' || event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        advance();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  if (line === undefined) return null;
  const speaker = STORY_SPEAKERS[line.speaker];
  const portraitUrl = speaker.portraitId !== null ? portraitOf(speaker.portraitId) : null;
  const biome = BIOMES[scene.biome];
  const shownText = reduced ? fullText : fullText.slice(0, revealedChars);

  return (
    <div
      class="story-veil"
      role="dialog"
      aria-modal="true"
      aria-label={`${scene.title} story scene`}
      data-testid="story-dialogue"
      data-scene={scene.id}
      style={{
        '--speaker-accent': speaker.accentHex,
        '--biome-accent': biome.accentHex,
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) advance();
      }}
    >
      <div class="panel story-box">
        <CornerFiligree variant="ceremony" />

        <div class="story-portrait-col" aria-hidden="true">
          <div class="story-portrait-ring">
            {portraitUrl !== null ? (
              <img
                src={portraitUrl}
                alt=""
                width="192"
                height="192"
                draggable={false}
                class="story-portrait-img"
              />
            ) : (
              <span class="story-narrator-glyph">✦</span>
            )}
          </div>
          <span class="story-mood-chip">{MOOD_LABELS[line.mood] ?? 'Chronicle'}</span>
        </div>

        <div class="story-content-col">
          <div class="story-header">
            <div>
              <span class="modal-kicker story-kicker">
                <span class="story-biome-tag">{biome.shortName}</span> {scene.kicker} ·{' '}
                {scene.title}
              </span>
              <h3 class="story-speaker-name" data-testid="story-speaker">
                {speaker.name}
                <small class="story-speaker-title"> · {speaker.title}</small>
              </h3>
            </div>
            <button
              type="button"
              class="quiet story-skip-btn"
              onClick={onComplete}
              data-testid="story-skip"
            >
              Skip Scene
            </button>
          </div>

          <p class="story-text" data-testid="story-text">
            {shownText}
          </p>

          <div class="story-footer">
            <div class="story-dots" aria-label={`Line ${lineIndex + 1} of ${lines.length}`}>
              {lines.map((_, idx) => (
                <span
                  key={idx}
                  class={
                    idx === lineIndex
                      ? 'story-dot active'
                      : idx < lineIndex
                        ? 'story-dot done'
                        : 'story-dot'
                  }
                />
              ))}
              <span class="dim small story-kbd-hint">Space / Click · Esc Skip</span>
            </div>
            <div class="story-controls">
              {lineIndex > 0 ? (
                <button
                  type="button"
                  class="quiet story-back-btn"
                  onClick={stepBack}
                  data-testid="story-back"
                >
                  ← Back
                </button>
              ) : null}
              <button
                ref={nextBtnRef}
                type="button"
                class="primary story-next-btn"
                onClick={advance}
                data-testid="story-next"
              >
                {isTyping ? 'Reveal' : isLastLine ? 'To Battle' : 'Continue →'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
