# Spécification de sécurité Firestore — ACM Wedding Manager

## 1. Invariants de données (Data Invariants)
1. **Default-Deny Global** : Tout chemin non explicitement autorisé est refusé (`match /{document=**} { allow read, write: if false; }`).
2. **Isolation PII** :
   - Les collections contenant des données personnelles sensibles (`guests` avec numéros de téléphone, `providers` avec contacts, `settings` avec emails/clés/webhooks) sont strictement limitées aux administrateurs vérifiés (`isAdmin()`).
   - Les invités publics accédant à `?rsvp=JA-XXX` ne lisent QUE `/publicEvent/main` (aucune donnée PII) et le document unitaire `/rsvpInvites/{inviteCode}` (`allow list: if false;` — aucune énumération possible) où seul `phoneHash` (SHA-256) est stocké.
3. **Verrouillage d'état RSVP (Terminal State Locking)** :
   - Un invité non authentifié sur `/rsvpInvites/{inviteCode}` ne peut soumettre une réponse qu'une seule fois (`existing().locked == false && incoming().locked == true`), uniquement avec `rsvp in ['Oui', 'Non']`, sans pouvoir altérer `code`, `guestId`, `name`, `type`, `table`, `phoneHash` ou `qrToken`.
   - Seul un administrateur vérifié (`isAdmin()`) peut déverrouiller ou modifier les champs d'un invité.
4. **Intégrité d'identité & anti-escalade de privilèges** :
   - `isAdmin()` exige impérativement `request.auth != null && request.auth.token.email_verified == true`. Un email non vérifié est refusé même s'il correspond à l'administrateur principal.
   - Seul un administrateur existant peut créer/modifier/supprimer un document dans `/admins/{adminId}` (aucune auto-promotion possible).
5. **Contrôle strict de schéma, tailles et timestamps** :
   - Chaque ID de document respecte `^[a-zA-Z0-9_\-]+$` et `size() <= 128`.
   - Chaque champ string possède une borne `.size()`, chaque liste (`allowedUids`) est bornée à `size() <= 10`, et chaque horodatage (`updatedAt` / `createdAt`) doit être égal à `request.time`.
   - Les requêtes `list` admin sont O(1) via `isBootstrappedAdmin()` ou appartenance à `resource.data.allowedUids` sans lecture imbriquée, et la liste publique des `checkins` vérifie en un seul `get()` constant que `submittedEntranceHash` correspond au `entranceKeyHash` de `/publicEvent/main`.

---

## 2. Les « Dirty Dozen » (12 payloads adversariaux)
1. **Unverified Admin Email Spoof** (`/guests/g1` read/write) : `auth = { email: 'arnoldmbimbi@gmail.com', email_verified: false }` → `PERMISSION_DENIED`.
2. **Self-Promotion Admin** (`/admins/attackerUid` create) : utilisateur standard `{ uid: 'attackerUid', email: 'attacker@evil.com', role: 'admin', ... }` → `PERMISSION_DENIED`.
3. **Public Guest List Scraping** (`/guests` list) : utilisateur anonyme ou non-admin exécutant `getDocs(collection(db, 'guests'))` → `PERMISSION_DENIED`.
4. **Public RsvpInvites Enumeration** (`/rsvpInvites` list) : utilisateur anonyme exécutant `getDocs(collection(db, 'rsvpInvites'))` → `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection** (`/guests/g99` create par admin) : ajout d'un champ non autorisé `isSuperAdmin: true` → `PERMISSION_DENIED`.
6. **ID Poisoning** (`/guests/../../../../etc/passwd` ou chaîne > 128 car.) → `PERMISSION_DENIED`.
7. **Denial-of-Wallet Oversized String** (`/budget/b99` create) : `name` de 5 000 caractères (`> 140`) → `PERMISSION_DENIED`.
8. **RSVP Double-Submission / Tampering After Lock** (`/rsvpInvites/JA-A2K` update anonyme alors que `existing().locked == true`) → `PERMISSION_DENIED`.
9. **RSVP Privilege Escalation on Public Update** (`/rsvpInvites/JA-B7M` update anonyme modifiant `table: 'VIP'` ou `qrToken: 'FORGED'`) → `PERMISSION_DENIED`.
10. **Client Timestamp Spoofing** (`/invoices/i99` create/update avec `updatedAt: new Date('2099-01-01')` au lieu de `request.time`) → `PERMISSION_DENIED`.
11. **Negative Financial Amount / Invalid Enum** (`/budget/b99` avec `amount: -500` ou `/invoices/i99` avec `status: 'Gratuit'`) → `PERMISSION_DENIED`.
12. **Unbounded Array Attack** (`/tables/t99` avec `allowedUids` de 25 éléments `> 10` ou premier élément non-string) → `PERMISSION_DENIED`.
