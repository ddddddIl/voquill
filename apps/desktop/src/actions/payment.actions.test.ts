import { beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL_APP_STATE } from "../state/app.state";
import { INITIAL_LOCAL_STATE } from "../state/local.state";
import { getAppState, setAppState } from "../store";
import {
  openPaymentDialog,
  tryOpenPaymentDialogForPricingPlan,
} from "./payment.actions";

const mocks = vi.hoisted(() => ({
  getPriceIdFromKey: vi.fn((key: string) => `price_${key}`),
}));

vi.mock("../utils/price.utils", () => ({
  getPriceIdFromKey: mocks.getPriceIdFromKey,
  PRICING_PLANS: ["community", "free", "pro_monthly", "pro_yearly"],
}));

const setPureMode = (enabled: boolean) => {
  setAppState({
    ...getAppState(),
    local: { ...INITIAL_LOCAL_STATE, pureModeEnabled: enabled },
  });
};

describe("payment actions in pure mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAppState(structuredClone(INITIAL_APP_STATE));
  });

  it("does not open the payment dialog", () => {
    setPureMode(true);
    const before = structuredClone(getAppState().payment);

    openPaymentDialog("price_pro_monthly");

    expect(getAppState().payment).toEqual(before);
    expect(getAppState().payment.open).toBe(false);
    expect(getAppState().payment.priceId).toBeNull();
  });

  it("refuses to open checkout for a pricing plan without resolving its price", () => {
    setPureMode(true);
    const before = structuredClone(getAppState().payment);

    expect(tryOpenPaymentDialogForPricingPlan("pro_monthly")).toBe(false);
    expect(mocks.getPriceIdFromKey).not.toHaveBeenCalled();
    expect(getAppState().payment).toEqual(before);
  });

  it("opens the payment dialog for a paid plan outside pure mode", () => {
    expect(tryOpenPaymentDialogForPricingPlan("pro_monthly")).toBe(true);
    expect(getAppState().payment).toEqual({
      open: true,
      priceId: "price_pro_monthly",
    });
  });
});
