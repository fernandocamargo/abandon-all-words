type Handler = {
  readonly route: string;
  readonly source: string;
};

export const handlers: readonly Handler[] = [
  {
    route: "GET /shipping-charge",
    source: "shipping-charge",
  },
];
