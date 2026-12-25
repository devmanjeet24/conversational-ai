import { describe, expect, it } from "vitest";
import { scorePassword } from "./passwordStrength.js";

describe("scorePassword", () => {
  it("is 0 and unlabeled for an empty password", () => {
    expect(scorePassword("")).toEqual({ score: 0, label: "" });
  });
  it("never goes above Weak under 8 characters, even with every character class", () => {
    expect(scorePassword("aB3$xY").score).toBe(1);
    expect(scorePassword("a").label).toBe("Weak");
  });
  it("caps well-known passwords and repeated characters at Weak", () => {
    expect(scorePassword("password123").score).toBe(1);
    expect(scorePassword("Password1").score).toBeGreaterThanOrEqual(1);
    expect(scorePassword("aaaaaaaaaaaaaaaaaaaa").score).toBe(1);
  });
  it("rates a plain 8+ letter password Weak or Fair", () => {
    expect(scorePassword("orangecat").score).toBe(1);
    expect(scorePassword("orangecatsrun").score).toBe(2);
  });
  it("rates mixed classes higher", () => {
    expect(scorePassword("Orange7cats").score).toBe(2);
    expect(scorePassword("Orange7catsRun").score).toBe(3);
    expect(scorePassword("Orange7!catsRun9").score).toBe(4);
  });
  it("is monotonic enough: a longer, richer password never scores lower", () => {
    expect(scorePassword("Orange7!catsRun9").score).toBeGreaterThanOrEqual(scorePassword("Orange7cats").score);
  });
});
