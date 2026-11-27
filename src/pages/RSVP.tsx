import { useMemo, useState } from 'react';
import {
  Copy,
  FileDown,
  Globe,
  Lock,
  LockOpen,
  QrCode,
  CheckCircle2,
  XCircle,
  Clock,
} from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import {
  formatRsvpDeadline,
  Guest,
  isRsvpLinkExpired,
  PUBLIC_HOSTING_URL,
  RsvpStatus,
} from '../types';
import { InvitationModal } from '../components/InvitationModal';
import { exportSimpleTablePdf } from '../utils/pdfReports';

export function RSVP() {
  const { guests, settings, upsertGuest, showToast } = useWedding();
  const [filter, setFilter] = useState<'ALL' | RsvpStatus>('ALL');
  const [inviteGuest, setInviteGuest] = useState<Guest | null>(null);
  const [usePublicHostingUrl, setUsePublicHostingUrl] = useState(true);

  const deadlineLabel = formatRsvpDeadline(settings.eventDate);
  const rsvpExpired = isRsvpLinkExpired(settings.eventDate);
  const rsvpBaseUrl = usePublicHostingUrl
    ? PUBLIC_HOSTING_URL
    : `${window.location.origin}${window.location.pathname}`;

  const counts = useMemo(
    () => ({
      oui: guests.filter((g) => g.rsvp === 'Oui').length,
      non: guests.filter((g) => g.rsvp === 'Non').length,
      wait: guests.filter((g) => g.rsvp === 'En attente').length,
    }),
    [guests],
  );

  const filtered = useMemo(
    () => guests.filter((g) => (filter === 'ALL' ? true : g.rsvp === filter)),
    [guests, filter],
  );

  const handleExportYesPdf = () => {
    const yesGuests = guests.filter((g) => g.rsvp === 'Oui');
    if (yesGuests.length === 0) return showToast('Aucun invité confirmé (Oui)', 'error');
    exportSimpleTablePdf(
      `Confirmés OUI — ${settings.coupleNames}`,
      `${yesGuests.length} invitation(s) confirmée(s) · ${settings.eventDate}`,
      ['Code', 'Invité', 'Type', 'Table'],
      yesGuests.map((g) => [g.code, g.name, g.type, g.table || 'À attribuer']),
      'Liste-RSVP-Confirmes.pdf',
    );
    showToast('Liste des confirmés exportée en PDF', 'success');
  };

  const copyPublicLink = async (g: Guest) => {
    const url = `${rsvpBaseUrl}?rsvp=${encodeURIComponent(g.code)}`;
    await navigator.clipboard?.writeText(url);
    showToast(`Lien RSVP copié pour ${g.name}`, 'gold');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            Suivi des réponses RSVP
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Seul l&apos;invité confirme sa présence · Liens actifs jusqu&apos;au{' '}
            <strong>{deadlineLabel}</strong> (2 jours avant le mariage)
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setUsePublicHostingUrl((v) => !v)}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1b1916] px-3.5 py-2 text-xs font-semibold hover:border-[#c9a227] transition cursor-pointer"
          >
            <Globe className="h-3.5 w-3.5 text-[#c9a227]" aria-hidden="true" />
            {usePublicHostingUrl ? 'Domaine : ja-mariage2026.ai.studio' : 'Domaine : aperçu actuel'}
          </button>
          <button
            type="button"
            onClick={handleExportYesPdf}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 py-2 text-sm font-semibold text-white dark:text-stone-950 cursor-pointer"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            Liste OUI (PDF)
          </button>
        </div>
      </div>

      {rsvpExpired && (
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs sm:text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            La date limite RSVP ({deadlineLabel}) est dépassée : les liens en attente sont automatiquement expirés.
          </span>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Confirmés</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400">{counts.oui}</div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>En attente</span>
            <Clock className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-400">{counts.wait}</div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Déclinés</span>
            <XCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-red-700 dark:text-red-400">{counts.non}</div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex flex-wrap gap-2">
        {(['ALL', 'Oui', 'En attente', 'Non'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`min-h-[40px] rounded-xl px-4 text-xs sm:text-sm font-semibold border transition cursor-pointer ${
              filter === st
                ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#c9a227] dark:text-stone-950'
                : 'bg-white dark:bg-[#1b1916] border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
            }`}
          >
            {st === 'ALL' ? `Tous (${guests.length})` : st}
          </button>
        ))}
      </div>

      {/* Responses Table */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 text-[11px] uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-4 py-3.5 font-semibold">Invité</th>
                <th className="px-4 py-3.5 font-semibold">Réponse</th>
                <th className="px-4 py-3.5 font-semibold hidden md:table-cell">Date / Heure</th>
                <th className="px-4 py-3.5 font-semibold hidden sm:table-cell">Message</th>
                <th className="px-4 py-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {filtered.map((g) => {
                const unlocked = g.rsvp === 'Oui';
                return (
                  <tr key={g.id} className="hover:bg-stone-50/60 dark:hover:bg-stone-800/30 transition">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-stone-900 dark:text-stone-100">{g.name}</div>
                      <div className="text-xs text-stone-500 font-mono-code">
                        {g.code} · {g.table || 'Sans table'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          g.rsvp === 'Oui'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : g.rsvp === 'Non'
                              ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {g.rsvp}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 hidden md:table-cell text-xs text-stone-500">
                      {g.rsvpDate ? `${g.rsvpDate} ${g.rsvpTime || ''}` : '—'}
                    </td>
                    <td className="px-4 py-3.5 hidden sm:table-cell text-xs text-stone-600 dark:text-stone-300 max-w-xs truncate">
                      {g.message || '—'}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => copyPublicLink(g)}
                          title="Copier le lien RSVP personnel"
                          aria-label={`Copier le lien RSVP de ${g.name}`}
                          className="p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                        >
                          <Copy className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setInviteGuest(g)}
                          title={
                            unlocked
                              ? 'Invitation activée & Export PDF'
                              : 'QR et invitation verrouillés jusqu’à réponse OUI de l’invité'
                          }
                          aria-label={`Voir le statut invitation de ${g.name}`}
                          className={`p-2 rounded-lg cursor-pointer ${
                            unlocked
                              ? 'text-[#9c7914] dark:text-[#e8d48b] hover:bg-amber-50 dark:hover:bg-amber-950/30'
                              : 'text-stone-400 dark:text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800'
                          }`}
                        >
                          {unlocked ? (
                            <QrCode className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Lock className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                        {g.locked && (
                          <button
                            type="button"
                            onClick={async () => {
                              await upsertGuest({
                                ...g,
                                rsvp: 'En attente',
                                locked: false,
                                invitationActive: false,
                                rsvpDate: '',
                                rsvpTime: '',
                              });
                              showToast(`RSVP réinitialisé pour ${g.name} (En attente)`, 'info');
                            }}
                            title="Réinitialiser et autoriser une nouvelle confirmation invité"
                            aria-label={`Déverrouiller ${g.name}`}
                            className="p-2 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                          >
                            <LockOpen className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {inviteGuest && <InvitationModal guest={inviteGuest} onClose={() => setInviteGuest(null)} />}
    </div>
  );
}

