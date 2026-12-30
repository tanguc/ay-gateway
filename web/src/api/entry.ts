import { api } from "./client";
import type { SignInAnswer } from "./session";

export type Entry = {
  people: boolean;
  damaged: boolean;
  /** someone from before passwords has none yet */
  without_password: boolean;
  /** the admin key is taken from this device */
  admin_key: boolean;
  /** what the gateway runs on, as Go names it. Only its own computer learns it */
  system?: string;
  places: { origin: string }[];
};

export type JoinInfo = { kind: "invite" | "password"; name: string; role_name: string; expires: string };

export const readEntry = () => api.get<Entry>("/entry");
export const signIn = (name: string, password: string) => api.post<SignInAnswer>("/sign-in", { name, password });
export const signInWithKey = (key: string) => api.post<SignInAnswer>("/session", { key });
export const readLink = (link: string) => api.post<JoinInfo>("/join", { link });
export const finishLink = (link: string, password: string) => api.post<SignInAnswer>("/join/finish", { link, password });
export const makeFirstOwner = (name: string, password: string) => api.post<SignInAnswer>("/people/first", { name, password });
