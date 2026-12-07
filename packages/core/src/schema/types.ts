export type DataValue = null | boolean | number | string | readonly DataValue[] | DataRecord;

export type DataRecord = {
  readonly [key: string]: DataValue;
};

export type ValidationIssue = {
  readonly path: string;
  readonly message: string;
};

export type ValidationResult<T> =
  | {
      readonly success: true;
      readonly output: T;
      readonly issues: readonly [];
    }
  | {
      readonly success: false;
      readonly issues: readonly ValidationIssue[];
    };
