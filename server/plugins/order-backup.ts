import { definePlugin } from "nitro";
import { runOrderBackup, type BackupEnvironment } from "../../src/lib/order-backup.server";

type ScheduledHookPayload = {
  controller: { cron: string; scheduledTime: number };
  env: BackupEnvironment;
};

export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook("cloudflare:scheduled", async (payload) => {
    const { controller, env } = payload as ScheduledHookPayload;
    if (controller.cron !== "*/5 * * * *") return;
    await runOrderBackup(env);
  });
});
