import { useQuery } from "@tanstack/react-query";
import type { Api } from "../api/client";

export function Sites({ api, onOpen }: { api: Api; onOpen: (id: string) => void }) {
  const q = useQuery({ queryKey: ["sites"], queryFn: () => api.sites() });
  if (q.isPending) return <p>Loading sites…</p>;
  if (q.isError) return <p role="alert">{q.error.message}</p>;
  if (q.data.length === 0) return <p>No sites yet.</p>;
  return (
    <ul>
      {q.data.map((s) => (
        <li key={s.id}>
          <button onClick={() => onOpen(s.id)}>{s.name}</button>
        </li>
      ))}
    </ul>
  );
}
