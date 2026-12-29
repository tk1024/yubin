const common = [
  "lg_code",
  "machiaza_id",
  "pref",
  "county",
  "city",
  "ward",
  "oaza_cho",
  "chome",
  "koaza",
  "machiaza_dist",
] as const;
export const townColumns = [
  ...common,
  "koaza_aka_code",
  "ablt_date",
  "rsdt_addr_flg",
] as const;
export const linkColumns = [
  ...common,
  "kyoto_st",
  "post_code",
  "dlt_date",
] as const;
