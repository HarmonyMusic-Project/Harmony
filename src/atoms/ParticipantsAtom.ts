import { atom } from 'jotai';

/** What a guest of a session may do: only listen, also add songs to the queue, or control playback like the host. */
export type Role = 'listen' | 'queue' | 'control';

export type Participant = { id: string; name?: string; avatarURL?: string; role?: Role };

export const participantsAtom = atom<Participant[]>([]);

/** What the host lets guests do, when it hasn't picked something else for one of them. */
export const defaultRoleAtom = atom<Role>('queue');
