/**
 * @vitest-environment jsdom
 */
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import TaskCheckbox from "./TaskCheckbox";

function Harness({ onToggle }: { onToggle: (next: boolean) => Promise<void> }) {
  const [checked, setChecked] = useState(false);
  return (
    <TaskCheckbox
      checked={checked}
      label="Tester le parcours"
      onToggle={async () => {
        await onToggle(!checked);
        setChecked((v) => !v);
      }}
    />
  );
}

describe("TaskCheckbox", () => {
  it("can be checked and then unchecked", async () => {
    const calls: boolean[] = [];
    render(<Harness onToggle={async (next) => void calls.push(next)} />);
    const box = screen.getByRole("checkbox", { name: /Cocher « Tester le parcours »/ });
    expect(box).not.toBeChecked();

    await userEvent.click(box);
    await waitFor(() => expect(screen.getByRole("checkbox")).toBeChecked());
    expect(screen.getByRole("checkbox")).toHaveAccessibleName(/Décocher/);

    await userEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeChecked());
    expect(calls).toEqual([true, false]);
  });

  it("ignores repeated clicks while the write is in flight", async () => {
    let release: () => void = () => {};
    const onToggle = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    render(<TaskCheckbox checked={false} label="X" onToggle={onToggle} />);
    const box = screen.getByRole("checkbox");
    await userEvent.click(box);
    expect(box).toBeDisabled();
    await userEvent.click(box);
    expect(onToggle).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(box).not.toBeDisabled());
  });

  it("re-enables after a failed write", async () => {
    const onToggle = vi.fn(() => Promise.reject(new Error("409")));
    render(<TaskCheckbox checked={false} label="X" onToggle={onToggle} />);
    await userEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeDisabled());
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
});
