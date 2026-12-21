import { produceAppState } from "../store";
import { getIsPureModeActive } from "../utils/pure-mode.utils";
import {
  getPriceIdFromKey,
  PRICING_PLANS,
  PricingPlan,
} from "../utils/price.utils";

export const openPaymentDialog = (priceId: string) => {
  if (getIsPureModeActive()) {
    return;
  }

  produceAppState((draft) => {
    draft.payment.open = true;
    draft.payment.priceId = priceId;
  });
};

export const tryOpenPaymentDialogForPricingPlan = (
  plan?: PricingPlan | string | null,
): boolean => {
  if (getIsPureModeActive()) {
    return false;
  }

  const castedPlan = plan as PricingPlan | undefined;
  if (!castedPlan || !PRICING_PLANS.includes(castedPlan)) {
    return false;
  }

  if (castedPlan === "free" || castedPlan === "community") {
    return false;
  }

  openPaymentDialog(getPriceIdFromKey(castedPlan));
  return true;
};
