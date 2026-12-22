import type { RemoteReceiverStatus } from "@voquill/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  startRemoteReceiver: vi.fn(),
  stopRemoteReceiver: vi.fn(),
  getRemoteReceiverStatus: vi.fn(),
  insertLocalTranscriptOutputViaPaste: vi.fn(),
  showSnackbar: vi.fn(),
  showErrorSnackbar: vi.fn(),
  createTranscription: vi.fn(),
  pruneTranscriptions: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: mocks.invoke,
}));

vi.mock("../utils/log.utils", () => ({
  getLogger: () => ({
    warning: () => {},
    info: () => {},
    error: () => {},
    verbose: () => {},
  }),
}));

vi.mock("../i18n/intl", () => ({
  getIntl: () => ({
    formatMessage: (descriptor: { defaultMessage: string }) =>
      descriptor.defaultMessage,
  }),
}));

vi.mock("../repos", () => ({
  getRemoteReceiverRepo: () => ({
    startRemoteReceiver: mocks.startRemoteReceiver,
    stopRemoteReceiver: mocks.stopRemoteReceiver,
    getRemoteReceiverStatus: mocks.getRemoteReceiverStatus,
  }),
  getTranscriptionRepo: () => ({
    createTranscription: mocks.createTranscription,
  }),
}));

vi.mock("../utils/output-routing.utils", () => ({
  insertLocalTranscriptOutputViaPaste:
    mocks.insertLocalTranscriptOutputViaPaste,
}));

vi.mock("./app.actions", () => ({
  showSnackbar: mocks.showSnackbar,
  showErrorSnackbar: mocks.showErrorSnackbar,
}));

vi.mock("./transcriptions.actions", () => ({
  pruneTranscriptions: mocks.pruneTranscriptions,
}));

const { sendRemoteTestOutput, sendTextToActiveRemoteTarget } =
  await import("./remote-output.actions");
const { startRemoteReceiver } = await import("./remote-receiver.actions");
const { handleRemoteFinalTextReceived } =
  await import("./remote-transcript.actions");

const setState = (pureMode: boolean) => {
  setAppState({
    ...structuredClone(INITIAL_APP_STATE),
    local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: pureMode },
  });
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("remote features in pure mode", () => {
  it("ignores remote output actions without invoking the sender", async () => {
    setState(true);

    await sendRemoteTestOutput("receiver-1");
    await sendTextToActiveRemoteTarget("hello");

    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.showSnackbar).not.toHaveBeenCalled();
    expect(mocks.showErrorSnackbar).not.toHaveBeenCalled();
  });

  it("still sends remote test output outside pure mode", async () => {
    setState(false);

    await sendRemoteTestOutput("receiver-1");

    expect(mocks.invoke).toHaveBeenCalledWith(
      "remote_sender_deliver_final_text",
      {
        args: {
          targetDeviceId: "receiver-1",
          text: "remote-transport-test",
          mode: "test",
        },
      },
    );
    expect(mocks.showSnackbar).toHaveBeenCalledTimes(1);
  });

  it("refuses to start the remote receiver and stops any running receiver", async () => {
    const stopped = {
      enabled: false,
      deviceId: "device-1",
    } as RemoteReceiverStatus;
    mocks.stopRemoteReceiver.mockResolvedValue(stopped);
    setState(true);

    const status = await startRemoteReceiver(9000);

    expect(status).toEqual(stopped);
    expect(mocks.startRemoteReceiver).not.toHaveBeenCalled();
    expect(mocks.stopRemoteReceiver).toHaveBeenCalledTimes(1);
    expect(getAppState().remoteReceiverStatus).toEqual(stopped);
  });

  it("ignores incoming remote text without inserting or storing it", async () => {
    setState(true);

    await handleRemoteFinalTextReceived({
      senderDeviceId: "sender-1",
      eventId: "event-1",
      text: "remote text",
      mode: "dictation",
      createdAt: "2026-12-21T00:00:00.000Z",
    });

    expect(mocks.insertLocalTranscriptOutputViaPaste).not.toHaveBeenCalled();
    expect(mocks.createTranscription).not.toHaveBeenCalled();
    expect(mocks.pruneTranscriptions).not.toHaveBeenCalled();
    expect(mocks.showSnackbar).not.toHaveBeenCalled();
  });
});
