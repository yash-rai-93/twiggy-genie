import type { Reply } from "../../packages/contracts/index.ts";

// Only rewrite phrases we can show for review. Leave unsupported Hindi visible.
const words = new Map(
  Object.entries({
    एक: "ek",
    दो: "do",
    तीन: "teen",
    चार: "chaar",
    पांच: "paanch",
    पाँच: "paanch",
    सौ: "sau",
    हजार: "hazaar",
    हज़ार: "hazaar",
    के: "ke",
    अंदर: "andar",
    अन्दर: "andar",
    तक: "tak",
    से: "se",
    कम: "kam",
    रुपये: "rupaye",
    रुपए: "rupaye",
    पाव: "pav",
    पाऊ: "pav",
    भाजी: "bhaji",
    पावभाजी: "pav bhaji",
    डोसा: "dosa",
    मसाला: "masala",
    इडली: "idli",
    पनीर: "paneer",
    बिरयानी: "biryani",
    मुझे: "mujhe",
    दिखाओ: "dikhao",
    कर: "kar",
    मंगवा: "mangwa",
    चाहिए: "chahiye",
    वेज: "veg",
    शाकाहारी: "veg",
    मिर्च: "mirch",
    तीखा: "teekha",
    कुछ: "kuch",
    मूंगफली: "peanut",
    मूँगफली: "peanut",
    नहीं: "nahi",
    बिना: "without",
    मिनट: "min",
    और: "aur",
    हाँ: "haan",
    हां: "haan",
  }),
);
const numerals = new Map(
  Object.entries({
    ek: 1,
    do: 2,
    teen: 3,
    char: 4,
    chaar: 4,
    paanch: 5,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
  }),
);
export function reviewText(raw: string) {
  return raw
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[\u0900-\u0963]+/gu, (w) => words.get(w) ?? w)
    .replace(/।/g, ".")
    .replace(
      /\b(ek|do|teen|chaar|char|paanch|one|two|three|four|five|[1-9])\s+(sau|hundred|hazaar|hazar|thousand)\b/gi,
      (_, n: string, unit: string) =>
        String(
          (numerals.get(n.toLowerCase()) ?? Number(n)) *
            (/sau|hundred/i.test(unit) ? 100 : 1000),
        ),
    )
    .replace(/(\d)\s+(?:rupaye|rupees?)\s+(ke andar|se kam)/gi, "$1 $2")
    .trim();
}

export function voiceWarning(text: string) {
  if (
    /\b(?:cancel|confirm|haan|han|yes|place it|go ahead|place order)\b/i.test(
      text,
    )
  )
    return "Use the order controls to approve or cancel. Voice can only help prepare your cart.";
  if (
    /[\u0900-\u0963]|\b(?:hundred|thousand|sau|hazaar|hazar|lakh)\b|\d+\s+\d+|\d+\.\d+|\b(?:or|ya|not sure|mat)\b/i.test(
      text,
    )
  )
    return "Please clarify the request in English or Roman Hinglish. Use digits for amounts.";
  if (text.length > 1000) return "Shorten your request to 1,000 characters.";
  return "";
}

export function speechSummary(reply: Reply, lang: string) {
  // Use public menu fields only. Never hand a receipt, profile or transcript to speech synthesis.
  if (reply.preview) {
    const { items, total } = reply.preview;
    const title = items.map((d) => d.quantity + " × " + d.name).join(", ");
    return lang === "hi-IN"
      ? title + "। कुल " + total + " रुपये। ऑर्डर करने से पहले जाँच लें।"
      : title +
          ". Total " +
          total +
          " rupees. Check the order before confirming.";
  }
  if (reply.offers?.length) {
    const dish = reply.offers[0];
    const lead = lang === "hi-IN" ? "एक विकल्प है " : "One option is ";
    return (
      lead +
      dish.name +
      ", " +
      dish.price +
      (lang === "hi-IN" ? " रुपये।" : " rupees.")
    );
  }
  return reply.text;
}

// Select the exact words for correction. These shortcuts do not set order constraints.
export function corrections(message: string) {
  const parts = [];
  const qty = message.match(
    /^(?:(?:get|add|order|mujhe)\s+)?(ek|do|teen|chaar|char|paanch|one|two|three|four|five|\d{1,2})\b(?!\s*(?:not|ke|se|tak|min|it|you|rupaye|rupees?))/i,
  );
  if (qty) {
    const count = numerals.get(qty[1].toLowerCase()) ?? Number(qty[1]);
    parts.push({
      label: count + (count === 1 ? " portion" : " portions"),
      start: qty[0].length - qty[1].length,
      end: qty[0].length,
    });
  }
  const price = message.match(
    /(?:₹\s*|\b(?:under|below|within|budget)\s+)(\d[\d,]*)\b(?!\s*min)|\b(\d[\d,]*)\s*(?:ke andar|tak|se kam|rupaye|rupees?)/i,
  );
  if (price) {
    const digits = price[1] || price[2];
    const start = price.index! + price[0].indexOf(digits);
    parts.push({ label: "₹" + digits, start, end: start + digits.length });
  }
  return parts;
}
