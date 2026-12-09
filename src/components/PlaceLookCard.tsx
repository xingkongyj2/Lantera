import { useState } from "react";
import {
  ASSISTANT_BACKDROP_STYLES,
  OTHER_ASSISTANT_DEFAULT_BACKDROP,
  TIANSHU_DEFAULT_BACKDROP,
  parseAssistantBackdropStyle,
  setOtherAssistantBackdrop,
  setTianshuBackdrop,
  useOtherAssistantBackdrop,
  useTianshuBackdrop,
} from "@/lib/assistant-backdrop";
import { t } from "@/lib/i18n";
import { choosePlaceColor, usePlaceLook, type PlaceColorOutcome, type PlaceSwatch } from "@/lib/place-look";
import { PlacePicture } from "./PlacePicture";
import { Select } from "./Select";
import { SettingRow, SettingsRows } from "./SettingsPrimitives";
import { SwatchRadios } from "./SwatchRadios";
import { useSettingsPlace } from "./settings/settings-place";
import { sameFields, useStoreSelector } from "@/state/store-select";

function AssistantBackdropRows() {
  const tianshuStyle = useTianshuBackdrop();
  const otherStyle = useOtherAssistantBackdrop();
  return (
    <>
      <div data-tianshu-backdrop-setting="">
        <SettingRow
          title={t("placeLook.tianshuBackdrop")}
          subtitle={t("placeLook.tianshuBackdropLine")}
        >
          <Select
            size="sm"
            className="w-full max-w-[240px]"
            value={tianshuStyle}
            aria-label={t("placeLook.tianshuBackdropAria")}
            onChange={(event) =>
              setTianshuBackdrop(parseAssistantBackdropStyle(event.target.value, TIANSHU_DEFAULT_BACKDROP))
            }
          >
            {ASSISTANT_BACKDROP_STYLES.map((option) => (
              <option key={option} value={option}>
                {t(`placeLook.assistantBackdrop.${option}`)}
              </option>
            ))}
          </Select>
        </SettingRow>
      </div>
      <div data-other-assistant-backdrop-setting="">
        <SettingRow
          title={t("placeLook.otherAssistantBackdrop")}
          subtitle={t("placeLook.otherAssistantBackdropLine")}
        >
          <Select
            size="sm"
            className="w-full max-w-[240px]"
            value={otherStyle}
            aria-label={t("placeLook.otherAssistantBackdropAria")}
            onChange={(event) =>
              setOtherAssistantBackdrop(parseAssistantBackdropStyle(event.target.value, OTHER_ASSISTANT_DEFAULT_BACKDROP))
            }
          >
            {ASSISTANT_BACKDROP_STYLES.map((option) => (
              <option key={option} value={option}>
                {t(`placeLook.assistantBackdrop.${option}`)}
              </option>
            ))}
          </Select>
        </SettingRow>
      </div>
    </>
  );
}

export function PlaceLookRows() {
  const look = usePlaceLook();
  const place = useSettingsPlace();
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const computer = window.ogb?.app?.ownPage === true;
  const [pending, setPending] = useState<PlaceSwatch | null>(null);
  const [outcome, setOutcome] = useState<PlaceColorOutcome | null>(null);
  const locked = look?.change === null;
  const choose = (swatch: PlaceSwatch) => {
    if (!look || locked || pending || swatch === (look.swatch ?? "slate")) return;
    setPending(swatch);
    setOutcome(null);
    void choosePlaceColor(swatch).then((answer) => { setPending(null); setOutcome(answer); });
  };
  const note = outcome === "unsupported" ? t("placeLook.unsupported") : null;
  return <>
    {look && <div data-place-look={look.change ?? "locked"}>
      <SettingRow title={t("placeLook.sidebarColor")} subtitle={t("placeLook.colorLine", { place: place.name })}
        message={outcome === "failed" ? <p role="alert" className="text-danger">{t("placeLook.failed")}</p> : note && <p className="text-ink-secondary">{note}</p>}>
        <SwatchRadios value={pending ?? look.swatch} onChange={choose} label={computer ? t("placeLook.sidebarColor") : t("placeLook.aria", { name: place.name })}
          disabled={locked} offset="menu" none />
      </SettingRow>
    </div>}
    <AssistantBackdropRows />
    <PlacePicture banner={state.config?.workspaceBanner ?? null} canChange subtitle={t("placeLook.pictureLine")} />
  </>;
}

export function PlaceLookCard() {
  return <div data-sidebar-look data-settings-look="simple">
    <SettingsRows><PlaceLookRows /></SettingsRows>
  </div>;
}
