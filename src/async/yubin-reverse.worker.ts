import { resolvePostalCode } from "../reverse";
import { serve } from "./worker";

serve<Parameters<typeof resolvePostalCode>>(
  (args) => resolvePostalCode(...args),
  () => {
    resolvePostalCode("東京都千代田区千代田");
    resolvePostalCode("札幌市中央区北一条西", { companyName: "札幌市役所" });
  },
);
