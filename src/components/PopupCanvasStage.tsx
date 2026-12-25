'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  toSafeCssUrl,
  toYouTubeEmbedUrl,
  type CanvasBackground,
  type CanvasElement,
} from '@/lib/broadcast-types';

interface PopupCanvasStageProps {
  canvasWidth: number;
  canvasHeight: number;
  background: CanvasBackground;
  elements: CanvasElement[];
  borderColor?: string;
  borderRadius?: number;
  interactive?: boolean;
  selectedId?: string | null;
  onSelectElement?: (id: string | null) => void;
  onChangeElement?: (id: string, patch: Partial<CanvasElement>) => void;
  onCommitElement?: () => void;
  onActionClick?: (href?: string) => void;
}

type DragSession =
  | {
      kind: 'move';
      id: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: 'resize';
      id: string;
      corner: 'se' | 'sw' | 'ne' | 'nw';
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    };

/**
 * Shared proportional Word/Canva-style canvas renderer used by both the owner
 * Broadcast Studio editor (drag/resize handles) and the user-facing popup viewer.
 * Scales smoothly via `ResizeObserver` so coordinates look identical on desktop and mobile.
 */
export default function PopupCanvasStage({
  canvasWidth,
  canvasHeight,
  background,
  elements,
  borderColor = 'rgba(56,189,248,0.35)',
  borderRadius = 24,
  interactive = false,
  selectedId = null,
  onSelectElement,
  onChangeElement,
  onCommitElement,
  onActionClick,
}: PopupCanvasStageProps) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [dragSession, setDragSession] = useState<DragSession | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ xCenter: boolean; yCenter: boolean }>({
    xCenter: false,
    yCenter: false,
  });

  // Dynamically compute uniform CSS scale so any canvas fits its parent cleanly
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;

    const updateScale = () => {
      const w = el.clientWidth;
      if (w > 0 && canvasWidth > 0) {
        setScale(Math.min(1.25, w / canvasWidth));
      }
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [canvasWidth]);

  // Global pointer listeners during active move/resize gesture
  useEffect(() => {
    if (!dragSession || !interactive) return;

    const handleMove = (e: PointerEvent) => {
      const dx = (e.clientX - dragSession.startClientX) / (scale || 1);
      const dy = (e.clientY - dragSession.startClientY) / (scale || 1);

      if (dragSession.kind === 'move') {
        const targetEl = elements.find((item) => item.id === dragSession.id);
        const w = targetEl?.width ?? 100;
        const h = targetEl?.height ?? 60;
        let nextX = Math.round(dragSession.origX + dx);
        let nextY = Math.round(dragSession.origY + dy);

        // Gentle magnetic snap near exact horizontal or vertical canvas center
        const centerX = canvasWidth / 2 - w / 2;
        const centerY = canvasHeight / 2 - h / 2;
        const snapX = Math.abs(nextX - centerX) <= 8;
        const snapY = Math.abs(nextY - centerY) <= 8;
        if (snapX) nextX = Math.round(centerX);
        if (snapY) nextY = Math.round(centerY);

        setSnapGuides({ xCenter: snapX, yCenter: snapY });
        onChangeElement?.(dragSession.id, { x: nextX, y: nextY });
      } else {
        let x = dragSession.origX;
        let y = dragSession.origY;
        let width = dragSession.origW;
        let height = dragSession.origH;

        if (dragSession.corner.includes('e')) {
          width = Math.max(28, Math.round(dragSession.origW + dx));
        }
        if (dragSession.corner.includes('s')) {
          height = Math.max(28, Math.round(dragSession.origH + dy));
        }
        if (dragSession.corner.includes('w')) {
          const proposedW = Math.max(28, Math.round(dragSession.origW - dx));
          x = Math.round(dragSession.origX + (dragSession.origW - proposedW));
          width = proposedW;
        }
        if (dragSession.corner.includes('n')) {
          const proposedH = Math.max(28, Math.round(dragSession.origH - dy));
          y = Math.round(dragSession.origY + (dragSession.origH - proposedH));
          height = proposedH;
        }

        onChangeElement?.(dragSession.id, { x, y, width, height });
      }
    };

    const handleUp = () => {
      setDragSession(null);
      setSnapGuides({ xCenter: false, yCenter: false });
      onCommitElement?.();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [
    dragSession,
    interactive,
    scale,
    elements,
    canvasWidth,
    canvasHeight,
    onChangeElement,
    onCommitElement,
  ]);

  const safeBgUrl = background.type === 'image' ? toSafeCssUrl(background.imageUrl) : '';
  const bgStyle: React.CSSProperties =
    background.type === 'image' && safeBgUrl
      ? {
          backgroundImage: `url("${safeBgUrl}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundColor: background.color || '#0f172a',
        }
      : background.type === 'solid'
      ? { backgroundColor: background.color || '#0f172a' }
      : {
          backgroundImage: `linear-gradient(${background.gradientAngle ?? 135}deg, ${
            background.gradientFrom || '#0f172a'
          }, ${background.gradientTo || '#312e81'})`,
        };

  const sortedElements = [...elements].sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

  const renderElementContent = (el: CanvasElement) => {
    const fillBg =
      el.fillGradientTo && el.fillColor && el.fillColor !== 'transparent'
        ? `linear-gradient(135deg, ${el.fillColor}, ${el.fillGradientTo})`
        : el.fillColor || 'transparent';

    const textBaseStyle: React.CSSProperties = {
      fontSize: `${
        !interactive && scale > 0 && scale < 0.75
          ? Math.min(48, Math.max(el.fontSize || 18, Math.round(13 / scale)))
          : el.fontSize || 18
      }px`,
      fontWeight:
        el.fontWeight === 'black' ? 900 : el.fontWeight === 'bold' ? 700 : 400,
      fontStyle: el.fontStyle || 'normal',
      textAlign: el.textAlign || 'center',
      color: el.textColor || '#ffffff',
      lineHeight: 1.35,
      wordBreak: 'break-word',
      whiteSpace: 'pre-wrap',
    };

    if (el.type === 'text') {
      return (
        <div
          className="flex h-full w-full items-center p-2"
          style={{
            background: fillBg,
            borderRadius: `${el.borderRadius ?? 8}px`,
            border:
              (el.borderWidth ?? 0) > 0
                ? `${el.borderWidth}px solid ${el.borderColor || '#ffffff40'}`
                : undefined,
            boxShadow: el.shadow ? '0 10px 25px rgba(0,0,0,0.35)' : undefined,
            justifyContent:
              el.textAlign === 'left'
                ? 'flex-start'
                : el.textAlign === 'right'
                ? 'flex-end'
                : 'center',
          }}
        >
          <div className="w-full" style={textBaseStyle}>
            {el.text || 'Text Box'}
          </div>
        </div>
      );
    }

    if (el.type === 'shape') {
      if (el.shapeKind === 'star' || el.shapeKind === 'arrow-right') {
        const strokeWidth = el.borderWidth ?? 0;
        const fill = el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : '#facc15';
        return (
          <div className="relative flex h-full w-full items-center justify-center">
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="h-full w-full"
              style={{
                filter: el.shadow ? 'drop-shadow(0 8px 16px rgba(0,0,0,0.4))' : undefined,
              }}
            >
              {el.shapeKind === 'star' ? (
                <polygon
                  points="50,4 63,34 96,38 71,60 78,93 50,76 22,93 29,60 4,38 37,34"
                  fill={fill}
                  stroke={strokeWidth > 0 ? el.borderColor || '#ffffff' : 'none'}
                  strokeWidth={strokeWidth * 2}
                />
              ) : (
                <polygon
                  points="4,30 62,30 62,10 96,50 62,90 62,70 4,70"
                  fill={fill}
                  stroke={strokeWidth > 0 ? el.borderColor || '#ffffff' : 'none'}
                  strokeWidth={strokeWidth * 2}
                />
              )}
            </svg>
            {el.text && (
              <span className="pointer-events-none absolute inset-2 flex items-center justify-center px-2" style={textBaseStyle}>
                {el.text}
              </span>
            )}
          </div>
        );
      }

      const radius =
        el.shapeKind === 'circle'
          ? '50%'
          : el.shapeKind === 'pill' || el.shapeKind === 'badge'
          ? '9999px'
          : el.shapeKind === 'rectangle'
          ? '0px'
          : `${el.borderRadius ?? 18}px`;

      return (
        <div
          className="flex h-full w-full items-center justify-center px-3"
          style={{
            background: fillBg,
            borderRadius: radius,
            border:
              (el.borderWidth ?? 0) > 0
                ? `${el.borderWidth}px solid ${el.borderColor || '#ffffff50'}`
                : undefined,
            boxShadow: el.shadow ? '0 12px 30px rgba(0,0,0,0.35)' : undefined,
          }}
        >
          {el.text && (
            <span className="w-full" style={textBaseStyle}>
              {el.text}
            </span>
          )}
        </div>
      );
    }

    if (el.type === 'image') {
      return (
        <div
          className="h-full w-full overflow-hidden bg-slate-900/50"
          style={{
            borderRadius: `${el.borderRadius ?? 14}px`,
            border:
              (el.borderWidth ?? 0) > 0
                ? `${el.borderWidth}px solid ${el.borderColor || '#ffffff40'}`
                : undefined,
            boxShadow: el.shadow ? '0 12px 30px rgba(0,0,0,0.4)' : undefined,
          }}
        >
          {el.mediaUrl ? (
            <img
              src={el.mediaUrl}
              alt={el.text || 'Announcement visual'}
              draggable={false}
              className={`h-full w-full select-none ${
                el.objectFit === 'contain' ? 'object-contain' : 'object-cover'
              }`}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-slate-400">
              Add Image URL or Upload
            </div>
          )}
        </div>
      );
    }

    if (el.type === 'video') {
      const embedUrl = el.mediaUrl ? toYouTubeEmbedUrl(el.mediaUrl) : null;
      return (
        <div
          className="h-full w-full overflow-hidden bg-black"
          style={{
            borderRadius: `${el.borderRadius ?? 14}px`,
            border:
              (el.borderWidth ?? 0) > 0
                ? `${el.borderWidth}px solid ${el.borderColor || '#ffffff40'}`
                : undefined,
            boxShadow: el.shadow ? '0 14px 32px rgba(0,0,0,0.45)' : undefined,
          }}
        >
          {embedUrl ? (
            <iframe
              src={embedUrl}
              title={el.text || 'Popup video'}
              className={`h-full w-full border-0 ${interactive ? 'pointer-events-none' : ''}`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : el.mediaUrl ? (
            <video
              src={el.mediaUrl}
              controls={!interactive}
              autoPlay={!interactive && Boolean(el.autoplay)}
              muted={el.muted !== false}
              loop={Boolean(el.loop)}
              playsInline
              className={`h-full w-full ${
                el.objectFit === 'contain' ? 'object-contain' : 'object-cover'
              } ${interactive ? 'pointer-events-none' : ''}`}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-slate-400">
              Upload MP4/WebM or Paste YouTube URL
            </div>
          )}
        </div>
      );
    }

    // Interactive Call-to-Action Button
    return (
      <button
        type="button"
        onClick={(e) => {
          if (interactive) {
            e.preventDefault();
            return;
          }
          onActionClick?.(el.href);
        }}
        className="flex h-full w-full items-center justify-center px-4 transition-transform active:scale-95"
        style={{
          ...textBaseStyle,
          background: fillBg,
          borderRadius: `${el.borderRadius ?? 14}px`,
          border:
            (el.borderWidth ?? 0) > 0
              ? `${el.borderWidth}px solid ${el.borderColor || '#ffffff40'}`
              : undefined,
          boxShadow: el.shadow ? '0 12px 26px rgba(0,0,0,0.38)' : undefined,
          cursor: interactive ? 'move' : 'pointer',
        }}
      >
        {el.text || 'Learn More'}
      </button>
    );
  };

  const scaledWidth = canvasWidth * scale;
  const scaledHeight = canvasHeight * scale;

  return (
    <div ref={outerRef} className="w-full min-w-0 flex justify-center">
      <div
        className="relative overflow-hidden shadow-2xl"
        style={{
          width: `${scaledWidth}px`,
          height: `${scaledHeight}px`,
          borderRadius: `${Math.round(borderRadius * scale)}px`,
          border: `1px solid ${borderColor}`,
        }}
      >
        <div
          onPointerDown={(e) => {
            if (!interactive) return;
            if (e.target === e.currentTarget) {
              onSelectElement?.(null);
            }
          }}
          className="relative origin-top-left select-none overflow-hidden"
          style={{
            width: `${canvasWidth}px`,
            height: `${canvasHeight}px`,
            transform: `scale(${scale})`,
            ...bgStyle,
          }}
        >
          {/* Optional Center Alignment Guides during Dragging */}
          {interactive && snapGuides.xCenter && (
            <div className="pointer-events-none absolute inset-y-0 left-1/2 z-[120] w-px -translate-x-1/2 bg-cyan-400/80" />
          )}
          {interactive && snapGuides.yCenter && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 z-[120] h-px -translate-y-1/2 bg-cyan-400/80" />
          )}

          {sortedElements.map((el) => {
            const isSelected = interactive && selectedId === el.id;
            return (
              <div
                key={el.id}
                onPointerDown={(e) => {
                  if (!interactive) return;
                  e.stopPropagation();
                  onSelectElement?.(el.id);
                  setDragSession({
                    kind: 'move',
                    id: el.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: el.x,
                    origY: el.y,
                  });
                }}
                style={{
                  position: 'absolute',
                  left: `${el.x}px`,
                  top: `${el.y}px`,
                  width: `${el.width}px`,
                  height: `${el.height}px`,
                  transform: `rotate(${el.rotation || 0}deg)`,
                  zIndex: el.zIndex || 1,
                  opacity: el.opacity ?? 1,
                  cursor: interactive ? 'move' : undefined,
                  touchAction: interactive ? 'none' : undefined,
                }}
                className={isSelected ? 'ring-2 ring-cyan-400 ring-offset-0' : ''}
              >
                {renderElementContent(el)}

                {/* Word/Canva Corner Resize Handles */}
                {isSelected &&
                  (['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                    const posClass =
                      corner === 'nw'
                        ? '-left-1.5 -top-1.5 cursor-nwse-resize'
                        : corner === 'ne'
                        ? '-right-1.5 -top-1.5 cursor-nesw-resize'
                        : corner === 'sw'
                        ? '-left-1.5 -bottom-1.5 cursor-nesw-resize'
                        : '-right-1.5 -bottom-1.5 cursor-nwse-resize';

                    return (
                      <div
                        key={corner}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDragSession({
                            kind: 'resize',
                            id: el.id,
                            corner,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            origX: el.x,
                            origY: el.y,
                            origW: el.width,
                            origH: el.height,
                          });
                        }}
                        className={`absolute z-30 h-3.5 w-3.5 rounded-full border-2 border-slate-950 bg-cyan-400 shadow ${posClass}`}
                      />
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
