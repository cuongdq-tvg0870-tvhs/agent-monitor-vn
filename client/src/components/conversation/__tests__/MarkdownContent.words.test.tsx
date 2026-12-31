/**
 * @file snake_case names must survive the inline emphasis parser.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownContent } from "../MarkdownContent";

describe("MarkdownContent underscores", () => {
  it("keeps snake_case names and still renders real emphasis", () => {
    const { container } = render(
      <MarkdownContent text={"bảng AutomationMetaUsage_scope_bucket_idx và _nhấn mạnh_ nhé"} />
    );
    expect(screen.getByText(/AutomationMetaUsage_scope_bucket_idx/)).toBeInTheDocument();
    expect([...container.querySelectorAll("em")].map((e) => e.textContent)).toEqual(["nhấn mạnh"]);
  });
});
