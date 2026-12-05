import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2, Music2, Pause, Play, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { isCloudAudioUrl, resolveAudioSrcToPlayableUrl } from '../utils/rsvpAudioStorage';

const SILENT_UNLOCK_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface RsvpAudioPlayerHandle {
  isPlaying: () => boolean;
  isUserPaused: () => boolean;
  primeForConfirmation: () => void;
  startAfterConfirmation: () => void;
  abortPrime: () => void;
}

interface RsvpAudioPlayerProps {
  src?: string;
  enabled?: boolean;
  title?: string;
  defaultVolume?: number;
}

function sanitizeAudioSrc(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('fs-audio://')) return val;
  if (val.startsWith('/api/rsvp-audio/files/')) return val;
  if (/^https?:\/\//i.test(val)) return val;
  return '';
}

export const RsvpAudioPlayer = forwardRef<RsvpAudioPlayerHandle, RsvpAudioPlayerProps>(
  function RsvpAudioPlayer({ src, enabled, title, defaultVolume = 0.7 }, ref) {
    const { t } = useLanguage();
    const safeSrc = useMemo(() => sanitizeAudioSrc(src), [src]);
    const normalizedDefaultVol = Number.isFinite(defaultVolume)
      ? Math.min(1, Math.max(0, defaultVolume))
      : 0.7;

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const userAdjustedVolumeRef = useRef(false);
    const userPausedRef = useRef(false);
    const primedRef = useRef(false);
    const pendingAutoPlayRef = useRef(false);

    const [playableUrl, setPlayableUrl] = useState<string>('');
    const [loadingAudio, setLoadingAudio] = useState<boolean>(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [volume, setVolume] = useState<number>(normalizedDefaultVol);
    const [audioError, setAudioError] = useState(false);

    const isPlayingRef = useRef(false);
    isPlayingRef.current = isPlaying;

    // Sync admin default volume unless guest manually adjusted slider
    useEffect(() => {
      if (!userAdjustedVolumeRef.current) {
        setVolume(normalizedDefaultVol);
        if (audioRef.current) {
          audioRef.current.volume = normalizedDefaultVol;
        }
      }
    }, [normalizedDefaultVol]);

    // Preload cloud audio chunks into a local Blob URL whenever src/enabled updates
    useEffect(() => {
      let active = true;
      userPausedRef.current = false;
      primedRef.current = false;
      pendingAutoPlayRef.current = false;
      setAudioError(false);
      setIsPlaying(false);

      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }

      if (!enabled || !safeSrc) {
        setPlayableUrl('');
        setLoadingAudio(false);
        return () => {
          active = false;
        };
      }

      if (!isCloudAudioUrl(safeSrc)) {
        setPlayableUrl(safeSrc);
        setLoadingAudio(false);
        return () => {
          active = false;
        };
      }

      setLoadingAudio(true);
      setPlayableUrl('');
      resolveAudioSrcToPlayableUrl(safeSrc)
        .then((blobUrl) => {
          if (!active) return;
          if (!blobUrl) {
            setAudioError(true);
            return;
          }
          setPlayableUrl(blobUrl);
          setAudioError(false);

          // If guest already clicked Play or confirmed RSVP while chunks finished downloading
          if (pendingAutoPlayRef.current && !userPausedRef.current && audioRef.current) {
            const audio = audioRef.current;
            audio.src = blobUrl;
            audio.volume = volume;
            audio.muted = isMuted;
            audio
              .play()
              .then(() => {
                if (active) {
                  setIsPlaying(true);
                  pendingAutoPlayRef.current = false;
                }
              })
              .catch(() => {
                if (active) {
                  setIsPlaying(false);
                  pendingAutoPlayRef.current = false;
                }
              });
          }
        })
        .catch(() => {
          if (!active) return;
          setAudioError(true);
          pendingAutoPlayRef.current = false;
        })
        .finally(() => {
          if (active) setLoadingAudio(false);
        });

      return () => {
        active = false;
      };
    }, [safeSrc, enabled]);

    useEffect(() => {
      if (audioRef.current && !primedRef.current) {
        audioRef.current.volume = volume;
        audioRef.current.muted = isMuted;
      }
    }, [volume, isMuted]);

    useImperativeHandle(
      ref,
      () => ({
        isPlaying: () => isPlayingRef.current,
        isUserPaused: () => userPausedRef.current,
        primeForConfirmation: () => {
          const audio = audioRef.current;
          if (
            !enabled ||
            !safeSrc ||
            (audioError && !isCloudAudioUrl(safeSrc)) ||
            userPausedRef.current ||
            isPlayingRef.current ||
            !audio
          ) {
            return;
          }
          primedRef.current = true;
          try {
            if (!audio.src || audio.src === window.location.href) {
              audio.src = playableUrl || SILENT_UNLOCK_WAV;
            }
            audio.muted = true;
            audio.volume = volume;
            void audio.play().catch(() => {
              // Ignore unlock errors; startAfterConfirmation will retry cleanly
            });
          } catch {
            // Non-blocking
          }
        },
        startAfterConfirmation: () => {
          const audio = audioRef.current;
          primedRef.current = false;
          if (!enabled || !safeSrc || userPausedRef.current || !audio) {
            return;
          }
          if (isPlayingRef.current) {
            audio.muted = isMuted;
            audio.volume = volume;
            return;
          }
          pendingAutoPlayRef.current = true;
          if (!playableUrl) {
            if (isCloudAudioUrl(safeSrc) && !loadingAudio) {
              setAudioError(false);
              setLoadingAudio(true);
              resolveAudioSrcToPlayableUrl(safeSrc)
                .then((blobUrl) => {
                  if (!blobUrl) {
                    setAudioError(true);
                    pendingAutoPlayRef.current = false;
                    return;
                  }
                  setPlayableUrl(blobUrl);
                  setAudioError(false);
                  if (pendingAutoPlayRef.current && !userPausedRef.current && audioRef.current) {
                    const a = audioRef.current;
                    a.src = blobUrl;
                    a.volume = volume;
                    a.muted = isMuted;
                    a.play()
                      .then(() => {
                        setIsPlaying(true);
                        pendingAutoPlayRef.current = false;
                      })
                      .catch(() => {
                        setIsPlaying(false);
                        pendingAutoPlayRef.current = false;
                      });
                  }
                })
                .catch(() => {
                  setAudioError(true);
                  pendingAutoPlayRef.current = false;
                })
                .finally(() => {
                  setLoadingAudio(false);
                });
            }
            return;
          }
          if (audio.src !== playableUrl) {
            audio.src = playableUrl;
            audio.currentTime = 0;
          }
          audio.muted = isMuted;
          audio.volume = volume;
          audio
            .play()
            .then(() => {
              setIsPlaying(true);
              pendingAutoPlayRef.current = false;
            })
            .catch(() => {
              setIsPlaying(false);
              pendingAutoPlayRef.current = false;
            });
        },
        abortPrime: () => {
          primedRef.current = false;
          pendingAutoPlayRef.current = false;
          const audio = audioRef.current;
          if (audio && !isPlayingRef.current) {
            audio.pause();
            if (playableUrl) {
              audio.src = playableUrl;
            }
            audio.currentTime = 0;
            audio.muted = isMuted;
          }
        },
      }),
      [enabled, safeSrc, audioError, loadingAudio, playableUrl, volume, isMuted],
    );

    if (!enabled || !safeSrc) {
      return null;
    }

    const handlePlay = async () => {
      const audio = audioRef.current;
      if (!audio) return;
      userPausedRef.current = false;
      primedRef.current = false;

      if (!playableUrl) {
        pendingAutoPlayRef.current = true;
        setAudioError(false);
        try {
          audio.src = SILENT_UNLOCK_WAV;
          audio.muted = true;
          await audio.play();
        } catch {
          // Wait for chunk download
        }
        if (isCloudAudioUrl(safeSrc) && !loadingAudio) {
          setLoadingAudio(true);
          resolveAudioSrcToPlayableUrl(safeSrc)
            .then((blobUrl) => {
              if (!blobUrl) {
                setAudioError(true);
                pendingAutoPlayRef.current = false;
                return;
              }
              setPlayableUrl(blobUrl);
              setAudioError(false);
              if (pendingAutoPlayRef.current && !userPausedRef.current && audioRef.current) {
                const a = audioRef.current;
                a.src = blobUrl;
                a.volume = volume;
                a.muted = isMuted;
                a.play()
                  .then(() => {
                    setIsPlaying(true);
                    pendingAutoPlayRef.current = false;
                  })
                  .catch(() => {
                    setIsPlaying(false);
                    pendingAutoPlayRef.current = false;
                  });
              }
            })
            .catch(() => {
              setAudioError(true);
              pendingAutoPlayRef.current = false;
            })
            .finally(() => {
              setLoadingAudio(false);
            });
        }
        return;
      }

      if (audioError) {
        setAudioError(false);
      }

      try {
        if (audio.src !== playableUrl || audioError) {
          audio.src = playableUrl;
          audio.load();
        }
        audio.volume = volume;
        audio.muted = isMuted;
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
        setAudioError(true);
      }
    };

    const handlePause = () => {
      const audio = audioRef.current;
      userPausedRef.current = true;
      primedRef.current = false;
      pendingAutoPlayRef.current = false;
      if (audio) {
        audio.pause();
      }
      setIsPlaying(false);
    };

    const handleToggleMute = () => {
      setIsMuted((prev) => {
        const next = !prev;
        if (audioRef.current) {
          audioRef.current.muted = next;
        }
        return next;
      });
    };

    const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextVol = Math.min(1, Math.max(0, Number(e.target.value)));
      userAdjustedVolumeRef.current = true;
      setVolume(nextVol);
      if (nextVol > 0 && isMuted) {
        setIsMuted(false);
      }
      if (audioRef.current) {
        audioRef.current.volume = nextVol;
        if (nextVol > 0) audioRef.current.muted = false;
      }
    };

    const renderVolumeIcon = () => {
      if (isMuted || volume === 0) {
        return <VolumeX className="h-3.5 w-3.5 text-[#A66E4F] dark:text-[#D9B8A7]" aria-hidden="true" />;
      }
      if (volume < 0.5) {
        return <Volume1 className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />;
      }
      return <Volume2 className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />;
    };

    return (
      <div
        role="region"
        aria-label={title || t('pub.audioTitleDefault')}
        className="inline-flex items-center gap-1 sm:gap-1.5 rounded-xl border border-[#B88952]/35 bg-white/80 dark:bg-[#1E1816]/85 px-2 sm:px-2.5 py-1 shadow-xs backdrop-blur-sm max-w-full"
      >
        <audio
          ref={audioRef}
          src={playableUrl || undefined}
          loop
          preload="auto"
          onPlay={() => {
            if (!userPausedRef.current && !primedRef.current) setIsPlaying(true);
          }}
          onPause={() => setIsPlaying(false)}
          onError={() => {
            if (primedRef.current) return;
            setIsPlaying(false);
            if (playableUrl) setAudioError(true);
          }}
        />

        {/* Visual playback equalizer indicator */}
        <div
          className="flex items-end gap-[2px] h-3.5 px-0.5 shrink-0"
          title={audioError ? t('pub.audioUnavailable') : isPlaying ? t('pub.audioPlayingLabel') : t('pub.audioPausedLabel')}
          aria-hidden="true"
        >
          {loadingAudio ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B88952]" />
          ) : isPlaying && !isMuted && !audioError ? (
            <>
              <span className="w-[2.5px] rounded-full bg-[#B88952] animate-[pulse_0.85s_ease-in-out_infinite] h-3" />
              <span className="w-[2.5px] rounded-full bg-[#C98267] animate-[pulse_0.65s_ease-in-out_infinite_0.15s] h-2" />
              <span className="w-[2.5px] rounded-full bg-[#B88952] animate-[pulse_0.95s_ease-in-out_infinite_0.3s] h-3.5" />
            </>
          ) : (
            <Music2 className="h-3.5 w-3.5 text-[#B88952]/75" />
          )}
        </div>

        {/* Track title on md+ screens */}
        {title && (
          <span className="hidden md:inline max-w-[115px] truncate text-[11px] font-semibold text-[#6D5145] dark:text-[#D9B8A7] pr-0.5">
            {title}
          </span>
        )}

        {/* Play button */}
        <button
          type="button"
          onClick={handlePlay}
          disabled={isPlaying || (audioError && !isCloudAudioUrl(safeSrc))}
          title={audioError ? t('pub.audioUnavailable') : t('pub.audioPlay')}
          aria-label={t('pub.audioPlay')}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-all cursor-pointer disabled:cursor-default ${
            isPlaying
              ? 'border-[#B88952] bg-[#B88952] text-[#171515] shadow-xs'
              : audioError
                ? 'border-[#D9B8A7]/40 text-[#6D5145]/40 opacity-50'
                : 'border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-[#FAF5EF] dark:bg-[#29211F] text-[#171515] dark:text-[#F4EDE5] hover:border-[#B88952]'
          }`}
        >
          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
        </button>

        {/* Pause button */}
        <button
          type="button"
          onClick={handlePause}
          disabled={!isPlaying || audioError}
          title={t('pub.audioPause')}
          aria-label={t('pub.audioPause')}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-all cursor-pointer disabled:cursor-default ${
            !isPlaying || audioError
              ? 'border-[#D9B8A7]/40 dark:border-[#6D5145]/40 text-[#6D5145]/45 dark:text-[#D9B8A7]/35 opacity-60'
              : 'border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-[#FAF5EF] dark:bg-[#29211F] text-[#171515] dark:text-[#F4EDE5] hover:border-[#B88952]'
          }`}
        >
          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        {/* Volume icon / Mute & Unmute toggle */}
        <button
          type="button"
          onClick={handleToggleMute}
          disabled={audioError}
          title={isMuted ? t('pub.audioUnmute') : t('pub.audioMute')}
          aria-label={isMuted ? t('pub.audioUnmute') : t('pub.audioMute')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent hover:border-[#B88952]/50 hover:bg-[#FAF5EF] dark:hover:bg-[#29211F] transition-colors cursor-pointer disabled:opacity-45"
        >
          {renderVolumeIcon()}
        </button>

        {/* Volume slider */}
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={isMuted ? 0 : volume}
          disabled={audioError}
          onChange={handleVolumeChange}
          aria-label={t('pub.audioVolume')}
          className="w-12 sm:w-16 md:w-20 h-1.5 accent-[#B88952] cursor-pointer disabled:opacity-45"
        />
      </div>
    );
  },
);
