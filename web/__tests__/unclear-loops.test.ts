// @vitest-environment jsdom
// When a loop's type is unclear, the tutor should help the student reason it out: which link is
// unclear and why, what the loop would be either way, and which way it leans (professor's request).
import { describe, expect, it } from "vitest";

import { explainUnclear } from "@/lib/equation";
import { ModelGraph } from "@/lib/engine";
import { parseStella } from "@/lib/stella";
import { parseVensim } from "@/lib/vensim";

const stella = (births: string, extra = "") => `<?xml version="1.0" encoding="utf-8"?>
<xmile version="1.0" xmlns="http://docs.oasis-open.org/xmile/ns/XMILE/v1.0">
  <header><name>Herd</name></header>
  <model><variables>
    <stock name="Population"><eqn>10</eqn><inflow>Births</inflow></stock>
    <flow name="Births"><eqn>${births}</eqn></flow>
    <aux name="Capacity"><eqn>1000</eqn></aux>
    ${extra}
  </variables></model>
</xmile>`;

type Help = {
  type: string;
  leans_toward: string | null;
  unclear_links: { link: string; why_unclear: string; usually: string | null; if_more_leads_to_more: string; if_more_leads_to_less: string }[];
  how_to_teach_it: string;
};

describe("explainUnclear", () => {
  it("leans when at least 80% of tests go one way", () => {
    expect(explainUnclear({ up: 90, down: 10 })).toMatchObject({ lean: "+" });
    expect(explainUnclear({ up: 5, down: 95 })).toMatchObject({ lean: "-" });
    expect(explainUnclear({ up: 60, down: 40 }).lean).toBeUndefined();
    expect(explainUnclear({ up: 60, down: 40 }).reason).toMatch(/both ways/);
  });

  it("flips the lean through a falling lookup table, and gives a reason for a rise-and-fall table", () => {
    expect(explainUnclear({ up: 95, down: 5 }, "-").lean).toBe("-");
    expect(explainUnclear({ up: 95, down: 5 }, "?")).toEqual({ reason: expect.stringMatching(/up and then down/) });
    expect(explainUnclear({ up: 0, down: 0 }).reason).toMatch(/no effect/);
  });
});

describe("an unclear loop", () => {
  it("says which link is unclear, what each way would mean, and which way it leans", () => {
    // Logistic growth: more people means more births until the population passes half the capacity.
    const m = new ModelGraph(parseStella(stella("Population*(1-Population/Capacity)")));
    const loop = m.loops.find((l) => l.variables.length === 2)!;
    const help = m.loop(loop.id) as unknown as Help;
    expect(help.type).toBe("unknown");
    expect(help.unclear_links).toEqual([
      {
        link: "Population to Births",
        why_unclear: expect.stringMatching(/usually pushes one way \(\d+% of tested cases\) but reverses/),
        usually: "more Population usually leads to more Births",
        if_more_leads_to_more: "reinforcing",
        if_more_leads_to_less: "balancing",
      },
    ]);
    expect(help.leans_toward).toBe("reinforcing");
    expect(help.how_to_teach_it).toMatch(/Ask the student/);
  });

  it("gives no lean when a lookup table rises and then falls", () => {
    const m = new ModelGraph(
      parseStella(
        stella(
          "Population*Birth_Fraction",
          `<aux name="Birth Fraction"><eqn>Population</eqn>
             <gf><xscale min="0" max="1000"/><yscale min="0" max="1"/><ypts>0,0.8,1,0.3</ypts></gf></aux>`,
        ),
      ),
    );
    const loop = m.loops.find((l) => l.variables.includes("birth_fraction"))!;
    const help = m.loop(loop.id) as unknown as Help;
    expect(help.unclear_links[0]).toMatchObject({
      link: "Population to Birth Fraction",
      why_unclear: expect.stringMatching(/lookup table that goes up and then down/),
      usually: null,
    });
    expect(help.leans_toward).toBeNull();
  });

  it("an author's + or - mark settles the link, so the loop is no longer unclear", () => {
    const xml = stella("Population*(1-Population/Capacity)").replace(
      "</model>",
      `<views><view type="stock_flow"><connector polarity="+" uid="1"><from>Population</from><to>Births</to></connector></view></views></model>`,
    );
    const m = new ModelGraph(parseStella(xml));
    const loop = m.loops.find((l) => l.variables.length === 2)!;
    expect(loop.type).toBe("R");
    expect(m.loop(loop.id)).not.toHaveProperty("unclear_links");
  });

  it("works the same for Vensim files", () => {
    const mdl = `{UTF-8}
Population = INTEG(Births, 10) ~ people ~ |
Births = Population * (1 - Population / Capacity) ~ people/year ~ |
Capacity = 1000 ~ people ~ |
INITIAL TIME = 0 ~ year ~ |
FINAL TIME = 50 ~ year ~ |
TIME STEP = 1 ~ year ~ |
SAVEPER = TIME STEP ~ year ~ |
\\\\\\---/// Sketch information - do not modify anything except names
V300  Do not put anything below this section - it will be ignored
*View 1
`;
    const m = new ModelGraph(parseVensim(mdl));
    const loop = m.loops.find((l) => l.variables.length === 2)!;
    expect((m.loop(loop.id) as unknown as Help).leans_toward).toBe("reinforcing");
  });
});
