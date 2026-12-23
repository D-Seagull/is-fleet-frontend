import { AxiosError, type AxiosResponse } from "axios";
import { describe, expect, it } from "vitest";
import { apiErrorMessage } from "../api-error";

const withBody = (data: unknown) =>
  new AxiosError("x", undefined, undefined, undefined, {
    data,
  } as AxiosResponse);

describe("apiErrorMessage", () => {
  it("reads the text out of Nest's nested error body", () => {
    const body = (message: unknown) => ({
      statusCode: 409,
      message: { message, error: "Conflict", statusCode: 409 },
    });
    expect(apiErrorMessage(withBody(body("Number is taken")), "fb")).toBe(
      "Number is taken",
    );
    expect(apiErrorMessage(withBody(body(["Bad phone"])), "fb")).toBe(
      "Bad phone",
    );
  });
  it("reads a plain string or array", () => {
    expect(apiErrorMessage(withBody({ message: "x" }), "fb")).toBe("x");
    expect(apiErrorMessage(withBody({ message: ["a", "b"] }), "fb")).toBe("a");
  });
  it("falls back when there is no readable text", () => {
    expect(apiErrorMessage(withBody({ message: { code: "X" } }), "fb")).toBe("fb");
    expect(apiErrorMessage(withBody({ message: "errors.phoneFormat" }), "fb")).toBe("fb");
    expect(apiErrorMessage(withBody(undefined), "fb")).toBe("fb");
    expect(apiErrorMessage(new Error("offline"), "fb")).toBe("fb");
  });
});
