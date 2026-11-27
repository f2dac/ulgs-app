"use client";
import {
  createUserWithEmailAndPassword,
  FacebookAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  TwitterAuthProvider,
  updateProfile,
  type AuthProvider as FbProvider,
  type User,
} from "firebase/auth";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { getFirebase } from "@/lib/firebase-client";
import { useI18n } from "./i18n";

export type SocialProvider = "google" | "facebook" | "x";

interface AuthCtx {
  user: User | null;
  ready: boolean;
  signInEmail(email: string, password: string): Promise<void>;
  signUpEmail(name: string, email: string, password: string): Promise<void>;
  signInSocial(p: SocialProvider): Promise<void>;
  resetPassword(email: string): Promise<void>;
  sendVerification(): Promise<void>;
  /** Reload the user so emailVerified (and the ID token claim) is fresh. Returns emailVerified. */
  refreshUser(): Promise<boolean>;
  signOut(): Promise<void>;
  /** fetch() with the user's Firebase ID token attached. */
  authedFetch(input: string, init?: RequestInit): Promise<Response>;
}

const Ctx = createContext<AuthCtx | null>(null);

function provider(p: SocialProvider): FbProvider {
  if (p === "google") return new GoogleAuthProvider();
  if (p === "facebook") return new FacebookAuthProvider();
  return new TwitterAuthProvider();
}

/** Firebase error codes -> short human sentences. */
export function authMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? "";
  const map: Record<string, string> = {
    "auth/invalid-credential": "Email or password is wrong.",
    "auth/wrong-password": "Email or password is wrong.",
    "auth/user-not-found": "No account with that email yet.",
    "auth/email-already-in-use": "That email already has an account. Sign in instead.",
    "auth/weak-password": "Use at least 6 characters for the password.",
    "auth/invalid-email": "That email address does not look right.",
    "auth/popup-closed-by-user": "The sign-in window was closed.",
    "auth/cancelled-popup-request": "The sign-in window was closed.",
    "auth/operation-not-allowed": "This sign-in method is not switched on yet.",
    "auth/account-exists-with-different-credential":
      "You already signed up with another method for this email. Use that one.",
    "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
    "auth/network-request-failed": "Network error. Check your connection.",
  };
  return map[code] ?? (e instanceof Error ? e.message : "Sign-in failed");
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const { locale } = useI18n();

  useEffect(() => {
    // Firebase sends verification and reset emails in this language.
    getFirebase().auth.languageCode = locale === "zh" ? "zh_cn" : locale === "tw" ? "zh_tw" : locale;
  }, [locale]);

  useEffect(() => {
    const { auth } = getFirebase();
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setReady(true);
    });
  }, []);

  const value = useMemo<AuthCtx>(() => {
    const { auth } = getFirebase();
    return {
      user,
      ready,
      async signInEmail(email, password) {
        await signInWithEmailAndPassword(auth, email, password);
      },
      async signUpEmail(name, email, password) {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (name) await updateProfile(cred.user, { displayName: name });
        // Team invites only count verified emails, so send the link right away.
        await sendEmailVerification(cred.user).catch(() => {});
      },
      async signInSocial(p) {
        await signInWithPopup(auth, provider(p));
      },
      async resetPassword(email) {
        await sendPasswordResetEmail(auth, email);
      },
      async sendVerification() {
        if (auth.currentUser) await sendEmailVerification(auth.currentUser);
      },
      async refreshUser() {
        const u = auth.currentUser;
        if (!u) return false;
        const before = u.emailVerified;
        await u.reload();
        if (u.emailVerified !== before) await u.getIdToken(true);
        return u.emailVerified;
      },
      async signOut() {
        await fbSignOut(auth);
      },
      async authedFetch(input, init = {}) {
        const token = await auth.currentUser?.getIdToken();
        const headers = new Headers(init.headers);
        if (token) headers.set("authorization", `Bearer ${token}`);
        if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
        return fetch(input, { ...init, headers });
      },
    };
  }, [user, ready]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
