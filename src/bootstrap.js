import { requireHubMembership } from "./hub-access.js";
import { BootScreen } from "./app/boot/boot-screen.js";
import { runStartupChecks } from "./app/boot/startup-checks.js";
import { initializeMonetaCloudSync } from "./cloud/moneta-sync.js";

const bootRoot = document.getElementById("boot-layer");
const boot = new BootScreen(bootRoot);
boot.start();

try {
  boot.setPhase("access");
  await requireHubMembership();
  boot.markCheck("hub", "passed");

  boot.setPhase("cloud");
  await initializeMonetaCloudSync();
  boot.markCheck("cloud", "passed");

  boot.setPhase("application");
  await import("./app.js");
  boot.markCheck("application", "passed");

  boot.setPhase("workspace");
  await runStartupChecks(boot);
  boot.setPhase("ready");
  await boot.complete();
} catch (error) {
  boot.fail(error);
  console.error("MONETA could not complete startup.", error);
}
