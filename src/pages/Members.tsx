import { useState, type FormEvent } from "react";
import { ApiError, type Api } from "../api/client";
import type { Invite, Role } from "../api/types";

// APP-044. Invite only: Canopy has no endpoint yet to list or remove members.
type Props = { api: Api; siteId: string; now?: () => number };

export function Members({ api, siteId, now = () => Math.floor(Date.now() / 1000) }: Props) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [ends, setEnds] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    const invite: Invite = { email, role };
    if (ends) {
      // The end of the chosen day, in this browser's time zone.
      const at = new Date(`${ends}T23:59:59`).getTime() / 1000;
      if (!(at > now())) {
        setError("That end date has already passed.");
        return;
      }
      invite.expires_at = at;
    }
    setBusy(true);
    try {
      await api.invite(siteId, invite);
      // Canopy answers the same for an address with no account (CLD-015).
      setDone(`If ${email} has a Tendrix account, it now has ${role} access.`);
      setEmail("");
      setEnds("");
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 403
          ? "Only the site's owner can invite members."
          : err instanceof ApiError
            ? (err.detail ?? err.message)
            : "The invitation could not be sent.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <h2>Members</h2>
      <label>
        Email <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Role{" "}
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="member">Member: also modes and safety reset</option>
          <option value="guest">Guest: view, water, approve and hold</option>
          <option value="owner">Owner: also zones, profiles and members</option>
        </select>
      </label>
      <label>
        Access ends <input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
      </label>
      <button type="submit" disabled={busy}>Invite</button>
      {done && <p role="status">{done}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
