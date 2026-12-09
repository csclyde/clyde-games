const { Client, GatewayIntentBits, Partials } = require("discord.js");
const { createFarfieldQueue, registerFarfieldCapture, createHeptagramQueue, registerHeptagramCapture } = require("./farfieldQueue");
const { readConfig } = require("./config");
const { createFeedbackClient } = require("./feedbackClient");
const { registerFeedbackReactionHandler } = require("./discordFeedback");
const { startFeedbackBridge } = require("./feedbackBridge");
const { registerGoodTimesModerationHandler } = require("./goodTimesModeration");

let config;
try {
  config = readConfig();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (config.workQueueDatabaseURL) {
  const { Pool } = require("pg");
  config.workQueueDb = new Pool({ connectionString: config.workQueueDatabaseURL, max: 4,
    connectionTimeoutMillis: 4000, statement_timeout: 6000 });
  config.workQueueDb.on("error", () => console.error("PostgreSQL work queue connection interrupted"));
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

client.once("ready", (readyClient) => {
  console.log(`LittleClyde is watching as ${readyClient.user.tag}`);
  startFeedbackBridge(client, feedbackClient, config, console, 9992, farfieldQueue, heptagramQueue);
});

const farfieldQueue = createFarfieldQueue(config);
registerFarfieldCapture(client, farfieldQueue);
const heptagramQueue = createHeptagramQueue(config);
registerHeptagramCapture(client, heptagramQueue);
const feedbackClient = createFeedbackClient(config);
registerFeedbackReactionHandler(client, feedbackClient, config);
registerGoodTimesModerationHandler(client, config);

client.login(config.discordToken);
