export type Result<Success, Failure> =
  | {
      readonly ok: true;
      readonly value: Success;
    }
  | {
      readonly ok: false;
      readonly error: Failure;
    };

export function ok<Success, Failure = never>(value: Success): Result<Success, Failure> {
  return {
    ok: true,
    value,
  };
}

export function err<Failure, Success = never>(error: Failure): Result<Success, Failure> {
  return {
    ok: false,
    error,
  };
}
