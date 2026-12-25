import { useQueryClient } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminUserDetail } from "../../lib/adminApi";
import { renderWithQueryClient as render, screen, waitFor } from "../../test/test-utils";
import { AdminUserModal } from "./AdminUserModal";

vi.mock("../../lib/adminApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/adminApi")>()),
  fetchAdminUser: vi.fn(),
}));

import * as adminApi from "../../lib/adminApi";

afterEach(() => vi.resetAllMocks());

const detail = (readingCount: number) =>
  ({
    id: "u1",
    email: "tanaka@example.com",
    plan: "free",
    workspaceName: "w",
    createdAt: "2026-01-01T00:00:00Z",
    sensorCount: 0,
    readingCount,
    lastReadingAt: null,
    sensors: [],
  }) as unknown as AdminUserDetail;

function Refetch() {
  const client = useQueryClient();
  return <button onClick={() => void client.invalidateQueries()}>取り直す</button>;
}

describe("AdminUserModal", () => {
  it("取り直しで他の値が変わっても、入力中の値を上書きしない", async () => {
    vi.mocked(adminApi.fetchAdminUser).mockResolvedValueOnce(detail(1)).mockResolvedValue(detail(2));
    const user = userEvent.setup();
    render(
      <>
        <AdminUserModal token="t" userId="u1" onClose={vi.fn()} onChanged={vi.fn()} onAuthError={vi.fn()} />
        <Refetch />
      </>,
    );

    const input = await screen.findByLabelText("メールアドレス");
    await user.clear(input);
    await user.type(input, "new@example.com");
    await user.selectOptions(screen.getByLabelText("プラン"), "pro");
    await user.click(screen.getByRole("button", { name: "取り直す" }));
    await waitFor(() => expect(screen.getByText(/測定件数: 2/)).toBeInTheDocument());

    expect(input).toHaveValue("new@example.com");
    expect(screen.getByLabelText("プラン")).toHaveValue("pro");
  });
});
