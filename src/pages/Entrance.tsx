import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CheckCircle2, QrCode, ShieldAlert, Sparkles, Trash2, X } from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import { buildQRPayload, Guest, parseQRPayload } from '../types';

interface ScanOutcome {
  ok: boolean;
  kind: 'success' | 'already' | 'error';
  message: string;
  guest?: Guest;
}

export function Entrance() {
  const { guests, checkins, settings, upsertGuest, addCheckin, clearCheckins, showToast, confirmAction } =
    useWedding();

  const [scanInput, setScanInput] = useState('');
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('Initialisation de la caméra...');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stats = useMemo(() => {
    const validated = checkins.filter((c) => c.result === 'Entrée validée').length;
    const refused = checkins.filter((c) => c.result !== 'Entrée validée').length;
    return { validated, refused, total: checkins.length };
  }, [checkins]);

  const playTone = useCallback(
    (kind: 'success' | 'already' | 'error') => {
      if (settings.notifySound === false && settings.entranceSound === false) return;
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        gain.gain.value = 0.08;
        if (kind === 'success') {
          osc.frequency.value = 880;
          osc.start();
          setTimeout(() => {
            osc.frequency.value = 1174;
          }, 100);
          setTimeout(() => {
            osc.stop();
            ctx.close().catch(() => undefined);
          }, 320);
        } else if (kind === 'already') {
          osc.frequency.value = 523;
          osc.start();
          setTimeout(() => {
            osc.stop();
            ctx.close().catch(() => undefined);
          }, 260);
        } else {
          osc.type = 'square';
          osc.frequency.value = 210;
          osc.start();
          setTimeout(() => {
            osc.stop();
            ctx.close().catch(() => undefined);
          }, 300);
        }
      } catch {
        // audio blocked
      }
    },
    [settings.notifySound, settings.entranceSound],
  );

  const verifyCode = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed) {
        playTone('error');
        showToast('Saisissez un code ou scannez un QR', 'error');
        return;
      }

      const parsed = parseQRPayload(trimmed);
      const codeUpper = (parsed?.code || '').toUpperCase();
      const now = new Date();
      const timeStr = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      const foundByCode = guests.find((g) => g.code.toUpperCase() === codeUpper);
      const invalidToken =
        Boolean(parsed?.token) &&
        Boolean(foundByCode?.qrToken) &&
        foundByCode?.qrToken !== parsed?.token;

      let result = 'Entrée non validée';
      let guestName = 'Code inconnu';
      let tableName = '—';
      let logCode = codeUpper || trimmed;

      if (!foundByCode) {
        playTone('error');
        setOutcome({
          ok: false,
          kind: 'error',
          message: `Entrée refusée — code inconnu : ${logCode}`,
        });
      } else if (invalidToken) {
        playTone('error');
        guestName = `${foundByCode.name} (QR invalide)`;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        setOutcome({
          ok: false,
          kind: 'error',
          message: `Entrée refusée — jeton QR invalide pour ${foundByCode.name}`,
          guest: foundByCode,
        });
      } else if (foundByCode.checkedIn) {
        playTone('already');
        result = 'Déjà vérifiée';
        guestName = foundByCode.name;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        setOutcome({
          ok: false,
          kind: 'already',
          message: `Déjà vérifiée — ${foundByCode.name} est déjà entré(e)`,
          guest: foundByCode,
        });
      } else if (foundByCode.rsvp !== 'Oui') {
        playTone('error');
        guestName = foundByCode.name;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        const why = foundByCode.rsvp === 'Non' ? 'RSVP décliné' : 'RSVP non confirmé';
        setOutcome({
          ok: false,
          kind: 'error',
          message: `Entrée non validée — ${why} : ${foundByCode.name}`,
          guest: foundByCode,
        });
      } else {
        playTone('success');
        result = 'Entrée validée';
        guestName = foundByCode.name;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        await upsertGuest({
          ...foundByCode,
          checkedIn: true,
          checkedInAt: now.toISOString(),
        });
        setOutcome({
          ok: true,
          kind: 'success',
          message: `Bienvenue ${foundByCode.name} — entrée validée !`,
          guest: foundByCode,
        });
      }

      await addCheckin({
        time: timeStr,
        code: logCode,
        guest: guestName,
        table: tableName,
        result,
        payload: trimmed,
      });
      setScanInput('');
    },
    [guests, playTone, showToast, upsertGuest, addCheckin],
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = async () => {
    setCameraOpen(true);
    setCameraStatus('Demande accès caméra...');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraStatus('Caméra active — placez le QR code dans le cadre');

      let detector: { detect: (source: HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>> } | null = null;
      const win = window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => {
          detect: (s: HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
        };
      };
      if (win.BarcodeDetector) {
        try {
          detector = new win.BarcodeDetector({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }

      let locked = false;
      const tick = async () => {
        if (!streamRef.current || locked) return;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState >= 2) {
          const w = video.videoWidth || 640;
          const h = video.videoHeight || 480;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            let value: string | null = null;
            if (detector) {
              try {
                const codes = await detector.detect(canvas);
                if (codes?.[0]?.rawValue) value = codes[0].rawValue;
              } catch {
                // fallback jsQR
              }
            }
            if (!value) {
              const imgData = ctx.getImageData(0, 0, w, h);
              const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
              if (decoded?.data) value = decoded.data;
            }
            if (value) {
              locked = true;
              stopCamera();
              showToast('QR code détecté', 'success');
              await verifyCode(value);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setCameraStatus('Accès caméra impossible. Vérifiez les permissions navigateur.');
      showToast('Caméra indisponible', 'error');
    }
  };

  const simulateScan = async () => {
    const candidates = guests.filter((g) => g.rsvp === 'Oui' && !g.checkedIn);
    if (candidates.length === 0) {
      showToast('Aucun invité confirmé restant à scanner', 'error');
      return;
    }
    const g = candidates[Math.floor(Math.random() * candidates.length)];
    await verifyCode(buildQRPayload(g));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
          Contrôle d&apos;entrée (Jour J)
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-400">
          Scannez le QR code personnel (ACM|JA-XXX|TOKEN) ou saisissez le code invité
        </p>
      </div>

      {/* KPI */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="text-xs font-semibold text-stone-500">Entrées validées</div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400">
            {stats.validated}
          </div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="text-xs font-semibold text-stone-500">Refus / Doublons</div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-red-700 dark:text-red-400">{stats.refused}</div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="text-xs font-semibold text-stone-500">Total scans</div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold">{stats.total}</div>
        </div>
      </div>

      {/* Verification box */}
      <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold">Vérifier une invitation</h2>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={startCamera}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 py-2 text-sm font-semibold text-white dark:text-stone-950 cursor-pointer"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            Scanner QR (caméra)
          </button>
          <button
            type="button"
            onClick={simulateScan}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 dark:border-stone-700 px-4 py-2 text-sm font-semibold hover:border-[#c9a227] cursor-pointer"
          >
            <Sparkles className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
            Simuler
          </button>
          <input
            type="text"
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') verifyCode(scanInput);
            }}
            placeholder="Code JA-XXX ou payload ACM|..."
            className="flex-1 min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3.5 text-sm font-mono-code"
          />
          <button
            type="button"
            onClick={() => verifyCode(scanInput)}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 text-white px-5 py-2 text-sm font-semibold hover:bg-emerald-800 cursor-pointer"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            Vérifier
          </button>
        </div>

        {outcome && (
          <div
            role="status"
            className={`rounded-xl p-4 flex items-start gap-3 border ${
              outcome.kind === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : outcome.kind === 'already'
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
            }`}
          >
            {outcome.kind === 'success' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div className="text-sm space-y-0.5">
              <div className="font-bold">{outcome.message}</div>
              {outcome.guest && (
                <div className="text-xs opacity-85">
                  Table : {outcome.guest.table || '—'} · Type : {outcome.guest.type} · Code : {outcome.guest.code}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Check-in audit log */}
      <section className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
          <h2 className="text-base font-bold">Journal des contrôles</h2>
          {checkins.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                const ok = await confirmAction({
                  title: 'Effacer le journal des scans ?',
                  message: 'Toutes les entrées du journal seront supprimées.',
                  danger: true,
                });
                if (ok) {
                  await clearCheckins();
                  showToast('Journal effacé', 'info');
                }
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:underline cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Effacer
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 text-[11px] uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Heure</th>
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Invité</th>
                <th className="px-4 py-3 font-semibold hidden sm:table-cell">Table</th>
                <th className="px-4 py-3 font-semibold">Résultat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {checkins.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-stone-500">
                    Aucun scan enregistré.
                  </td>
                </tr>
              ) : (
                checkins.map((c) => {
                  const badge =
                    c.result === 'Entrée validée'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : c.result.includes('Déjà')
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300';
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-3 font-mono-code text-xs">{c.time}</td>
                      <td className="px-4 py-3 font-mono-code text-xs font-bold">{c.code}</td>
                      <td className="px-4 py-3 font-medium">{c.guest}</td>
                      <td className="px-4 py-3 hidden sm:table-cell">{c.table || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${badge}`}>{c.result}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Camera Scanner Modal */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Scanner un QR code</h2>
              <button type="button" onClick={stopCamera} aria-label="Fermer la caméra" className="p-1.5 cursor-pointer">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="relative rounded-xl overflow-hidden bg-black aspect-[3/4]">
              <video ref={videoRef} playsInline autoPlay muted className="w-full h-full object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <div className="absolute inset-[14%] border-2 border-[#c9a227] rounded-xl pointer-events-none" />
            </div>
            <p className="text-xs text-stone-600 dark:text-stone-400 text-center">{cameraStatus}</p>
          </div>
        </div>
      )}
    </div>
  );
}
