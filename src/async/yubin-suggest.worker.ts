import { nationalIndex } from "../address/national";
import { suggest } from "../suggest";
import { serve } from "./worker";

serve<Parameters<typeof suggest>>(
  (args) => suggest(...args),
  nationalIndex.getDictionary,
);
