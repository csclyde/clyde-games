const { Client, GatewayIntentBits, Partials } = require("discord.js");
const { createFarfieldQueue } = require("./farfieldQueue");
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
  startFeedbackBridge(client, feedbackClient, config, console, 9992, farfieldQueue);
});

const farfieldQueue = createFarfieldQueue(config);
if (farfieldQueue) client.on("messageCreate", message => {
  try { farfieldQueue.capture(message, client.user?.id); }
  catch { console.error("Could not persist a Farfield proposal"); }
});
const feedbackClient = createFeedbackClient(config);
registerFeedbackReactionHandler(client, feedbackClient, config);
registerGoodTimesModerationHandler(client, config);

client.login(config.discordToken);
