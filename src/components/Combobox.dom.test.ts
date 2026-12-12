// @vitest-environment happy-dom
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { Combobox, OptionSelect, type ComboboxOption, type OptionSelectProps } from "./Combobox";
import { SettingsDialog } from "./settings/SettingsDialog";

let host: HTMLDivElement;
let root: Root;

const OPTIONS: readonly ComboboxOption[] = [
  { value: "deepseek-flash", label: "DeepSeek Flash" },
  { value: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
];

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

const typeInto = (input: HTMLInputElement, value: string) => {
  flushSync(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const keyDown = (target: HTMLElement, key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  flushSync(() => target.dispatchEvent(event));
  return event;
};

const optionValues = () =>
  [...document.body.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')].map((el) => el.dataset.comboboxOption);

describe("Combobox", () => {
  it("shows every preset option even when one is already selected, picks on click, and accepts custom input", () => {
    const onChange = vi.fn();
    function Harness() {
      const [value, setValue] = useState("deepseek-flash");
      return createElement(Combobox, {
        value,
        onChange: (next) => { setValue(next); onChange(next); },
        options: OPTIONS,
        "aria-label": "Model",
      });
    }
    flushSync(() => root.render(createElement(Harness)));

    const input = host.querySelector<HTMLInputElement>("input")!;
    expect(input.value).toBe("deepseek-flash");
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();

    flushSync(() => input.click());
    expect(optionValues()).toEqual(["deepseek-flash", "deepseek-v4-pro"]);
    const selected = document.body.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    expect(selected?.dataset.comboboxOption).toBe("deepseek-flash");

    flushSync(() => document.body.querySelector<HTMLElement>('[data-combobox-option="deepseek-v4-pro"]')!.click());
    expect(input.value).toBe("deepseek-v4-pro");
    expect(onChange).toHaveBeenCalledWith("deepseek-v4-pro");
    expect(document.body.querySelector("[data-combobox-open]")).toBeNull();

    typeInto(input, "deepseek-custom-v5");
    expect(input.value).toBe("deepseek-custom-v5");

    flushSync(() => host.querySelector<HTMLButtonElement>("[data-combobox-toggle]")!.click());
    expect(optionValues()).toEqual(["deepseek-flash", "deepseek-v4-pro"]);
    expect(document.body.querySelector('[role="option"][aria-selected="true"]')).toBeNull();
  });

  it("supports keyboard navigation and stops Escape while open so an outer dialog stays open", () => {
    const onOuterEscape = vi.fn();
    function Harness() {
      const [value, setValue] = useState("deepseek-flash");
      return createElement("div", { onKeyDown: (e: KeyboardEvent) => { if (e.key === "Escape") onOuterEscape(); } },
        createElement(Combobox, { value, onChange: setValue, options: OPTIONS, "aria-label": "Model" }));
    }
    flushSync(() => root.render(createElement(Harness)));
    const input = host.querySelector<HTMLInputElement>("input")!;

    keyDown(input, "ArrowDown");
    expect(document.body.querySelector("[data-combobox-open]")).not.toBeNull();

    keyDown(input, "ArrowDown");
    keyDown(input, "Enter");
    expect(input.value).toBe("deepseek-v4-pro");
    expect(document.body.querySelector("[data-combobox-open]")).toBeNull();

    keyDown(input, "ArrowDown");
    expect(document.body.querySelector("[data-combobox-open]")).not.toBeNull();
    const esc = keyDown(input, "Escape");
    expect(esc.defaultPrevented).toBe(true);
    expect(onOuterEscape).not.toHaveBeenCalled();
    expect(document.body.querySelector("[data-combobox-open]")).toBeNull();
  });

  it("closes only the open dropdown on first Escape inside SettingsDialog, then closes the dialog on second Escape", () => {
    const onClose = vi.fn();
    function Harness() {
      const [value, setValue] = useState("deepseek-flash");
      return createElement(SettingsDialog, {
        title: "DeepSeek",
        onClose,
        children: createElement(Combobox, { value, onChange: setValue, options: OPTIONS, "aria-label": "Model" }),
      });
    }
    flushSync(() => root.render(createElement(Harness)));
    const input = document.body.querySelector<HTMLInputElement>("[data-combobox-input]")!;
    flushSync(() => input.click());
    expect(document.body.querySelector("[data-combobox-open]")).not.toBeNull();

    keyDown(input, "Escape");
    expect(document.body.querySelector("[data-combobox-open]")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    keyDown(input, "Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hides the dropdown toggle when no preset options are supplied", () => {
    flushSync(() => root.render(createElement(Combobox, {
      value: "custom-model",
      onChange: () => {},
      options: [],
      "aria-label": "Model",
    })));
    expect(host.querySelector("[data-combobox-toggle]")).toBeNull();
    flushSync(() => host.querySelector<HTMLInputElement>("input")!.click());
    expect(document.body.querySelector("[data-combobox-open]")).toBeNull();
  });
});

describe("OptionSelect", () => {
  it("opens a custom listbox, selects an option, and supports keyboard selection", () => {
    type Protocol = "auto" | "deepseek" | "qwen";
    function Harness() {
      const [value, setValue] = useState<Protocol>("auto");
      const props: OptionSelectProps<Protocol> = {
        value,
        onChange: setValue,
        "aria-label": "Protocol",
        options: [
          { value: "auto", label: "Auto" },
          { value: "deepseek", label: "DeepSeek" },
          { value: "qwen", label: "Qwen" },
        ],
      };
      return createElement(OptionSelect<Protocol>, props);
    }
    flushSync(() => root.render(createElement(Harness)));

    const trigger = host.querySelector<HTMLButtonElement>("[data-combobox-trigger]")!;
    expect(trigger.textContent).toContain("Auto");

    flushSync(() => trigger.click());
    expect(optionValues()).toEqual(["auto", "deepseek", "qwen"]);

    flushSync(() => document.body.querySelector<HTMLElement>('[data-combobox-option="qwen"]')!.click());
    expect(trigger.textContent).toContain("Qwen");
    expect(document.body.querySelector("[data-combobox-open]")).toBeNull();

    keyDown(trigger, "ArrowUp");
    keyDown(trigger, "ArrowUp");
    keyDown(trigger, "Enter");
    expect(trigger.textContent).toContain("DeepSeek");
  });
});
