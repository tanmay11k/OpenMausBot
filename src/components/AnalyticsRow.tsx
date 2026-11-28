import { t } from "@/lib/i18n";
import { SettingRow, Switch } from "./SettingsPrimitives";

export function AnalyticsRow({ simple = false }: { simple?: boolean }) {
  return (
    <SettingRow
      title={t("settings.analytics.title")}
      subtitle={simple ? "Telemetry and usage analytics are disabled." : "Telemetry and usage analytics are disabled in this build."}
    >
      <Switch
        checked={false}
        disabled
        aria-label={t("settings.analytics.aria")}
        onClick={() => {}}
      />
    </SettingRow>
  );
}
