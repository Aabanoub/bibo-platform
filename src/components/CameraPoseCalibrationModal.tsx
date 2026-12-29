'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  X,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CircleDot,
  Lock,
} from 'lucide-react';
import {
  captureSignatureFromVideo,
  saveEnrolledPoses,
  type TwoZoneSignature,
} from '@/lib/presence-detector';

interface PoseStep {
  id: string;
  label: string;
  instruction: string;
  icon: 'center' | 'down' | 'up' | 'left' | 'right';
}

const POSE_STEPS: PoseStep[] = [
  {
    id: 'center',
    label: 'Center',
    instruction: 'Sit comfortably and look straight at your laptop screen',
    icon: 'center',
  },
  {
    id: 'down',
    label: 'Look Down',
    instruction: 'Tilt your head down like you are writing in a notebook',
    icon: 'down',
  },
  {
    id: 'up',
    label: 'Look Up',
    instruction: 'Look slightly upward while keeping your shoulders seated',
    icon: 'up',
  },
  {
    id: 'left',
    label: 'Look Left',
    instruction: 'Turn your head gently to the left (e.g., side textbook)',
    icon: 'left',
  },
  {
    id: 'right',
    label: 'Look Right',
    instruction: 'Turn your head gently to the right (e.g., notes / calculator)',
    icon: 'right',
  },
];

interface Props {
  open: boolean;
  existingStream: MediaStream | null;
  onComplete: (poses: TwoZoneSignature[]) => void;
  onClose: () => void;
}

/**
 * Face-ID-style 5-pose desk calibration modal (Center, Down/Writing, Up, Left, Right).
 * Captures tiny 8x4 numeric color grids (<1 KB total) strictly in localStorage;
 * zero photos or video frames are saved or uploaded.
 */
export default function CameraPoseCalibrationModal({
  open,
  existingStream,
  onComplete,
  onClose,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [captured, setCaptured] = useState<TwoZoneSignature[]>([]);
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStepIndex(0);
    setCaptured([]);
    setError(null);

    let ownStream: MediaStream | null = null;
    let active = true;

    async function attachStream() {
      const video = videoRef.current;
      if (!video) return;
      if (existingStream && existingStream.active) {
        video.srcObject = existingStream;
        await video.play().catch(() => {});
        return;
      }
      try {
        ownStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
          audio: false,
        });
        if (!active) {
          ownStream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.srcObject = ownStream;
        await video.play().catch(() => {});
      } catch {
        setError('Could not access webcam. Please allow camera permission first.');
      }
    }

    void attachStream();

    return () => {
      active = false;
      if (ownStream) {
        ownStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [open, existingStream]);

  if (!open) return null;

  const step = POSE_STEPS[stepIndex] || POSE_STEPS[0];

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video) return;
    const sig = captureSignatureFromVideo(video);
    if (!sig) {
      setError('Camera is still warming up—wait a moment and tap Capture again.');
      return;
    }
    setError(null);
    setFlash(true);
    setTimeout(() => setFlash(false), 180);

    const nextCaptured = [...captured, sig];
    setCaptured(nextCaptured);

    if (stepIndex + 1 >= POSE_STEPS.length) {
      saveEnrolledPoses(nextCaptured);
      onComplete(nextCaptured);
    } else {
      setStepIndex(stepIndex + 1);
    }
  };

  const renderDirectionIcon = () => {
    const cls = 'w-7 h-7 text-blue-300';
    switch (step.icon) {
      case 'down':
        return <ArrowDown className={cls} />;
      case 'up':
        return <ArrowUp className={cls} />;
      case 'left':
        return <ArrowLeft className={cls} />;
      case 'right':
        return <ArrowRight className={cls} />;
      default:
        return <CircleDot className={cls} />;
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0F172A] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-500/35 flex items-center justify-center">
              <Camera className="w-4 h-4 text-blue-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Teach Evolve Your Study Poses</h2>
              <p className="text-[11px] text-slate-400">
                Step {stepIndex + 1} of {POSE_STEPS.length} • {step.label}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calibration"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Progress pills */}
          <div className="grid grid-cols-5 gap-1.5">
            {POSE_STEPS.map((s, idx) => {
              const done = idx < captured.length;
              const current = idx === stepIndex;
              return (
                <div
                  key={s.id}
                  className={`rounded-lg px-1.5 py-1.5 text-center border text-[10px] font-semibold transition ${
                    done
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : current
                      ? 'bg-blue-500/20 border-blue-400 text-white'
                      : 'bg-slate-900 border-slate-800 text-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-center gap-0.5">
                    {done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                    <span className="truncate">{s.label.replace('Look ', '')}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live Camera Frame with Guide Overlay */}
          <div className="relative rounded-2xl overflow-hidden border border-slate-700 bg-slate-950 aspect-[4/3]">
            <video
              ref={videoRef}
              muted
              playsInline
              className="w-full h-full object-cover -scale-x-100"
            />
            {flash && <div className="absolute inset-0 bg-white/50 pointer-events-none" />}
            {/* Subtle centered pose frame */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <div className="w-36 h-44 rounded-[44%] border-2 border-dashed border-blue-400/70 flex items-center justify-center bg-black/10">
                {renderDirectionIcon()}
              </div>
            </div>
          </div>

          <div className="text-center space-y-1">
            <p className="text-sm font-semibold text-white">{step.instruction}</p>
            <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
              <Lock className="w-3 h-3 text-blue-400 shrink-0" />
              <span>Saves tiny color math (&lt;1 KB) locally. No photos are stored or uploaded.</span>
            </p>
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/35 rounded-xl px-3 py-2 text-center">
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-950/50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-300 transition"
          >
            Skip
          </button>
          <button
            type="button"
            onClick={handleCapture}
            className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20 active:scale-[0.99] transition"
          >
            <Camera className="w-4 h-4" />
            <span>
              {stepIndex + 1 === POSE_STEPS.length
                ? `Capture ${step.label} & Finish`
                : `Capture ${step.label}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
