import { isDeepStrictEqual } from "node:util";
import { CommerceError, ensure } from "../catalogue/index.ts";
import {
  personalisation,
  type Personalisation,
  type PersonalisationPatch,
} from "../contracts/personalisation.ts";
import type { Profile } from "../contracts/index.ts";
import { changeProfile, type Account } from "./index.ts";

export class PersonalisationError extends CommerceError {
  constructor(
    public status: 403 | 409,
    message: string,
  ) {
    super(message);
  }
}

// Only the password authentication path may initialise this member. Guest and
// evaluation records never gain it through client-supplied profile fields.
export function initialPersonalisation(): Personalisation {
  return { version: 0, onboarding: "pending", favourite_cuisines: [] };
}

export function readPersonalisation(a: Account) {
  if (!a.personalisation)
    throw new PersonalisationError(403, "Sign in to personalise your account.");
  return personalisation.parse(a.personalisation);
}

function sameProfile(a: Profile, b: Profile) {
  const comparable = (p: Profile) => ({
    ...p,
    allergens: new Set(p.allergens),
  });
  return isDeepStrictEqual(comparable(a), comparable(b));
}

// Old web clients may still send a full PUT. Never let an unversioned write
// silently discard an active registered basket, even from a stale tab.
export function replaceOrderingProfile(a: Account, profile: Profile) {
  if (a.personalisation) {
    if (sameProfile(a.profile, profile)) return;
    if (Object.keys(a.lines).length || a.pending)
      throw new PersonalisationError(
        409,
        "Review your active cart and confirm the reset in account settings.",
      );
  }
  resetOrdering(a, profile);
}

function resetOrdering(a: Account, profile: Profile) {
  ensure(
    !a.chatLock || a.chatLock.until < Date.now(),
    "Wait for the current message",
  );
  changeProfile(a, profile);
}

export function updatePersonalisation(a: Account, patch: PersonalisationPatch) {
  const current = readPersonalisation(a);
  const { expected_version, ordering, ...edits } = patch;
  if (
    expected_version !== current.version ||
    (ordering && ordering.expected_cart_version !== a.version)
  )
    throw new PersonalisationError(
      409,
      "Settings or cart changed. Refresh before saving.",
    );

  // Null explicitly removes a field. Never write undefined into Firestore.
  const merged = { ...current, ...edits, version: current.version + 1 };
  for (const key of ["display_name", "birthday", "spice"] as const)
    if (merged[key] === null) delete merged[key];
  const next = personalisation.parse(merged);
  if (ordering && !sameProfile(a.profile, ordering.profile)) {
    resetOrdering(a, ordering.profile);
  }
  a.personalisation = next;
  return next;
}
