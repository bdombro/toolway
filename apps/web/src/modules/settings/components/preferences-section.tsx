import { SlidersHorizontalIcon } from "@hugeicons/core-free-icons";
import { useT } from "@/lib/i18n";
import { LanguageSetting } from "./language-setting";
import { SettingsSection } from "./settings-section";
import { ThemeSetting } from "./theme-setting";

export function PreferencesSection() {
  const t = useT();
  return (
    <SettingsSection icon={SlidersHorizontalIcon} title={t("settings.preferences.title")}>
      <ThemeSetting />
      <LanguageSetting />
    </SettingsSection>
  );
}
