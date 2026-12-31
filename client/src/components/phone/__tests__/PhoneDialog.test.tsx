/**
 * @file PhoneDialog.test.tsx
 * @description Pairing a phone from the computer, in every state the server can report.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { OpenOnPhone } from "../PhoneDialog";
import { api } from "../../../lib/api";

vi.mock("../../../lib/api", () => ({
  api: { phone: { status: vi.fn(), createCode: vi.fn(), removeDevice: vi.fn() } },
}));
const phone = vi.mocked(api.phone);
const device = { id: "d1", name: "iPhone", createdAt: 1, expiresAt: Date.now() + 1e9 };
const ready = { enabled: true, url: "https://mac.example", devices: [] as (typeof device)[] };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  phone.status.mockResolvedValue(ready);
  phone.createCode.mockImplementation(async () => ({
    code: "ABCD-EFGH",
    pairUrl: "https://mac.example/#pair=ABCDEFGH",
    expiresAt: Date.now() + 300_000,
  }));
});
afterEach(() => vi.useRealTimers());

const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
async function open() {
  render(<OpenOnPhone look="sidebar" />);
  fireEvent.click(screen.getByRole("button", { name: "Open on phone" }));
  await tick();
}

it("shows the QR code, the typed code and the time left, then a new code on request", async () => {
  await open();
  expect(screen.getByRole("img", { name: /QR code/ }).querySelector("path")).toBeTruthy();
  expect(screen.getByTestId("pair-code")).toHaveTextContent("ABCD-EFGH");
  expect(screen.getByRole("timer")).toHaveTextContent("5:00 left");
  await tick(61_000);
  expect(screen.getByRole("timer")).toHaveTextContent("3:59 left");
  await tick(240_000);
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText(/has expired/)).toBeInTheDocument();
  expect(screen.getByTestId("pair-code")).not.toHaveTextContent("ABCD-EFGH");
  fireEvent.click(screen.getByRole("button", { name: "New code" }));
  await tick();
  expect(phone.createCode).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("img")).toBeInTheDocument();
});

it("notices when the phone has been paired", async () => {
  await open();
  phone.status.mockResolvedValue({ ...ready, devices: [device] });
  await tick(3_000);
  expect(screen.getByText("iPhone is connected")).toBeInTheDocument();
  expect(screen.queryByRole("img")).toBeNull();
});

it("explains how to turn it on, without asking for a code", async () => {
  phone.status.mockResolvedValue({ enabled: false, url: null, devices: [] });
  await open();
  expect(screen.getByText("DIEN_THOAI=1 npm run start:safe")).toBeInTheDocument();
  expect(phone.createCode).not.toHaveBeenCalled();
});

it("without an address asks only for the missing step", async () => {
  phone.status.mockResolvedValue({ enabled: true, url: null, devices: [] });
  await open();
  expect(screen.queryByText("DIEN_THOAI=1 npm run start:safe")).toBeNull();
  expect(screen.getByText("bash local/dien-thoai.sh bat")).toBeInTheDocument();
  expect(phone.createCode).not.toHaveBeenCalled();
});

it("offers a retry when the status cannot be read, and closes with Escape", async () => {
  phone.status.mockRejectedValueOnce(new Error("down"));
  await open();
  expect(screen.getByRole("alert")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await tick();
  expect(screen.getByRole("img")).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("disconnects a device after a second click", async () => {
  phone.status.mockResolvedValue({ ...ready, devices: [device] });
  phone.removeDevice.mockResolvedValue(undefined);
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Disconnect iPhone" }));
  expect(phone.removeDevice).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  await tick();
  expect(phone.removeDevice).toHaveBeenCalledWith("d1");
});
