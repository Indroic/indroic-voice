const {
  withAndroidManifest,
  withAndroidStyles,
  withAppBuildGradle,
  withGradleProperties,
  withMainActivity,
} = require("@expo/config-plugins");

/**
 * Expo Config Plugin para Indroic Voice en Android:
 * 1. Define `@style/Theme.Transparent` para modo asistente / overlay flotante.
 * 2. Aplica `android:theme="@style/Theme.Transparent"` y registra `android.intent.action.ASSIST`.
 * 3. Restringe la compilación nativa exclusivamente a `arm64-v8a` (abiFilters + reactNativeArchitectures).
 */
function withIndroicVoiceAndroid(config) {
  // 1. Añadir Theme.Transparent en res/values/styles.xml
  config = withAndroidStyles(config, (cfg) => {
    const styles = cfg.modResults.resources.style || [];
    const exists = styles.some((s) => s.$ && s.$.name === "Theme.Transparent");
    if (!exists) {
      styles.push({
        $: {
          name: "Theme.Transparent",
          parent: "Theme.AppCompat.DayNight.NoActionBar",
        },
        item: [
          { $: { name: "android:windowIsTranslucent" }, _: "true" },
          { $: { name: "android:windowBackground" }, _: "@android:color/transparent" },
          { $: { name: "android:windowContentOverlay" }, _: "@null" },
          { $: { name: "android:windowNoTitle" }, _: "true" },
          { $: { name: "android:backgroundDimEnabled" }, _: "true" },
          { $: { name: "android:backgroundDimAmount" }, _: "0.45" },
          { $: { name: "android:statusBarColor" }, _: "@android:color/transparent" },
          { $: { name: "android:navigationBarColor" }, _: "@android:color/transparent" },
        ],
      });
    }
    cfg.modResults.resources.style = styles;
    return cfg;
  });

  // 2. Configurar MainActivity con Theme.Transparent e intent-filter android.intent.action.ASSIST
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) return cfg;

    const activities = app.activity || [];
    const mainActivity =
      activities.find((a) => a.$?.["android:name"] === ".MainActivity") || activities[0];

    if (mainActivity) {
      mainActivity.$["android:theme"] = "@style/Theme.Transparent";
      mainActivity.$["android:launchMode"] = "singleTask";
      mainActivity.$["android:excludeFromRecents"] = "false";

      const filters = mainActivity["intent-filter"] || [];
      const hasAssist = filters.some((f) =>
        (f.action || []).some(
          (act) => act.$?.["android:name"] === "android.intent.action.ASSIST"
        )
      );

      if (!hasAssist) {
        filters.push({
          action: [{ $: { "android:name": "android.intent.action.ASSIST" } }],
          category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
        });
      }
      mainActivity["intent-filter"] = filters;
    }

    return cfg;
  });

  // 3. Restringir abiFilters únicamente a arm64-v8a en android/app/build.gradle
  config = withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes('abiFilters "arm64-v8a"')) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /defaultConfig\s*\{/,
        `defaultConfig {\n        ndk {\n            abiFilters "arm64-v8a"\n        }`
      );
    }
    return cfg;
  });

  // 4. Forzar reactNativeArchitectures=arm64-v8a en gradle.properties
  config = withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const existing = props.find(
      (p) => p.type === "property" && p.key === "reactNativeArchitectures"
    );
    if (existing) {
      existing.value = "arm64-v8a";
    } else {
      props.push({
        type: "property",
        key: "reactNativeArchitectures",
        value: "arm64-v8a",
      });
    }
    return cfg;
  });

  // 5. Compatibilidad con React Native 0.89 (DefaultNewArchitectureEntryPoint.fabricEnabled eliminado)
  config = withMainActivity(config, (cfg) => {
    let contents = cfg.modResults.contents;
    contents = contents.replace(
      /^\s*import\s+com\.facebook\.react\.defaults\.DefaultNewArchitectureEntryPoint\.fabricEnabled\s*\r?\n/m,
      ""
    );
    contents = contents.replace(
      /DefaultReactActivityDelegate\(\s*this,\s*mainComponentName,\s*fabricEnabled\s*\)/m,
      "DefaultReactActivityDelegate(this, mainComponentName)"
    );
    cfg.modResults.contents = contents;
    return cfg;
  });

  return config;
}

module.exports = withIndroicVoiceAndroid;
