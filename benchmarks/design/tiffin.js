const {
  Cam,
  proj,
  fit,
  facing,
  circ,
  prism,
  solid,
  put,
  mk,
  poly,
  register,
  spring,
  stepS,
  disposer,
  pointer,
} = HL;
function mount({ stage, svg, read }, value) {
  const C = Cam(45, 0.5, 2.05);
  fit(
    C,
    [
      [-48, -48, 0],
      [48, 48, 95],
    ],
    200,
    160,
  );
  const P = proj(C),
    side = facing(C),
    bag = disposer();
  const tiers = ["Menu", "Cart", "Approval"];
  const parts = tiers.map((name, i) => ({
    name,
    i,
    lift: spring(0),
    box: solid(svg),
    lip: solid(svg),
    stamp: mk("path", { class: "nf" }, svg),
  }));
  const make = (r, a, b) =>
    prism(P, side, circ(r, 72), circ(r - 1.6, 72), a, b);
  const loop = register(stage, (dt) => {
    let again = false;
    for (const t of parts) {
      if (stepS(t.lift, dt)) again = true;
      const z = 4 + 27 * t.i + t.lift.x;
      put(t.box, make(47, z, z + 19));
      put(t.lip, make(49, z + 19, z + 22));
      const star = Array.from({ length: 8 }, (_, n) => {
        const r = n % 2 ? 4 : 15;
        return P(
          Math.cos((n * Math.PI) / 4) * r,
          Math.sin((n * Math.PI) / 4) * r,
          z + 22,
        );
      });
      t.stamp.setAttribute("d", poly(star));
    }
    return again;
  });
  let chosen = -1;
  function choose(index) {
    chosen = index;
    for (const t of parts) {
      t.lift.t = index !== -1 && t.i >= index ? value : 0;
      t.lip.sil.classList.toggle("hi", t.i === index);
    }
    read.textContent = tiers[index] || "rest";
    loop.wake();
  }
  bag.add(loop.unregister);
  bag.add(
    pointer(stage, {
      move: ([x, y]) =>
        choose(
          Math.abs(x - 200) > 104 || y < 40 || y > 280
            ? -1
            : y < 145
              ? 2
              : y < 193
                ? 1
                : 0,
        ),
      leave: () => choose(-1),
    }),
  );
  bag.add(() => svg.replaceChildren());
  choose(-1);
  return {
    set(v) {
      value = v;
      choose(chosen);
    },
    destroy: bag.dispose,
  };
}
hairline({
  name: "tiffin",
  means:
    "Lift a tier to inspect how a menu becomes a cart and a cart needs approval.",
  rules: [1, 3, 4, 5, 7],
  range: [10, 20, 28],
  tour: [[200, 219], [200, 165], [200, 101], null],
  mount,
});
