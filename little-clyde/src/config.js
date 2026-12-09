require("dotenv").config({ quiet: true });

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function readConfig() {
  return {
    discordToken: requireEnv("DISCORD_TOKEN"),
    protectedDiscordUserId: process.env.PROTECTED_DISCORD_USER_ID || "",
    protectedDiscordUsername: process.env.PROTECTED_DISCORD_USERNAME || "c_l_y_d_e_",
    feedbackIngestToken: process.env.FEEDBACK_INGEST_TOKEN || "",
    assetThreadScope: process.env.DISCORD_ASSET_THREAD_SCOPE || "",
    farfieldChannelId: process.env.DISCORD_FARFIELD_CHANNEL_ID || "",
    farfieldQueueFile: process.env.FARFIELD_QUEUE_FILE || "",
    heptagramChannelId: process.env.DISCORD_HEPTAGRAM_CHANNEL_ID || "",
    heptagramQueueFile: process.env.HEPTAGRAM_QUEUE_FILE || "",
    workQueueDatabaseURL: process.env.WORK_QUEUE_DATABASE_URL || "",
    discordReadGuildId: process.env.DISCORD_READ_GUILD_ID || "",
    feedbackInternalUrl: process.env.FEEDBACK_INTERNAL_URL || "http://127.0.0.1:9990/internal/discord",
    feedbackApiUrl: process.env.FEEDBACK_API_URL || "http://localhost:9990/feedback",
    feedbackProject: process.env.FEEDBACK_PROJECT || "Discord",
    feedbackEnv: process.env.FEEDBACK_ENV || "production",
    feedbackCategory: process.env.FEEDBACK_CATEGORY || "Discord",
  };
}

module.exports = {
  readConfig,
};
