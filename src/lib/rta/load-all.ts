import "server-only";
// Everything the RTA group needs, in one round: what the old site's page.tsx
// loaded on the server and handed to <RtaAnalytics>. Reads only, with the
// publishable key (lib/rta/load.ts).
import { loadAmcAaum, loadAmcAum, loadDataset, loadDefaultView, loadForecast, loadKfinSotp, loadMarketShare, loadSdDefault, loadValuation, loadWeightsDefault, loadIndustryFlows, loadAmcHistory } from "./load";
import { COMPANIES } from "./view";

export type RtaPayload = Awaited<ReturnType<typeof loadRtaPayload>>;

export async function loadRtaPayload() {
  const [datasets, valuations, defaultView, marketShare, forecast, amc, aaum, sotp, sdDefault, weightsDefault, flows, amcHist] = await Promise.all([
    Promise.all(COMPANIES.map((c) => loadDataset(c))),
    Promise.all(COMPANIES.map((c) => loadValuation(c))),
    loadDefaultView(),
    loadMarketShare(),
    loadForecast(),
    loadAmcAum(),
    loadAmcAaum(),
    loadKfinSotp(),
    loadSdDefault(),
    loadWeightsDefault(),
    loadIndustryFlows(),
    loadAmcHistory(),
  ]);
  return {
    datasets,
    valuations: Object.fromEntries(COMPANIES.map((c, i) => [c, valuations[i]])),
    defaultView,
    marketShare,
    forecast,
    amc,
    aaum,
    sotp,
    sdDefault,
    weightsDefault,
    flows,
    amcHist,
  };
}
