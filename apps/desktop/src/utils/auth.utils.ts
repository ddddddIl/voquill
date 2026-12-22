import { FirebaseApp } from "firebase/app";
import {
  Auth,
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  initializeAuth,
} from "firebase/auth";
import { getIsEmulators, isLinux } from "./env.utils";

let _auth: Auth | null = null;
let _app: FirebaseApp | null = null;

const initializeEffectiveAuth = (app: FirebaseApp): Auth => {
  const auth = isLinux()
    ? initializeAuth(app, { persistence: browserLocalPersistence })
    : getAuth(app);

  if (getIsEmulators()) {
    connectAuthEmulator(auth, "http://localhost:9099");
  }

  return auth;
};

export const configureEffectiveAuth = (app: FirebaseApp): void => {
  _app = app;
};

export const getEffectiveAuth = (): Auth => {
  if (!_auth) {
    if (!_app) {
      throw new Error(
        "Auth has not been initialized. Call configureEffectiveAuth first.",
      );
    }
    _auth = initializeEffectiveAuth(_app);
  }

  return _auth;
};

export const createEffectiveAuth = (app: FirebaseApp): Auth => {
  if (_auth) {
    throw new Error("Auth has already been initialized.");
  }

  configureEffectiveAuth(app);
  return getEffectiveAuth();
};
