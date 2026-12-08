import { randomUUID } from "node:crypto";
import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { connectToMongoDB } from "../events/mongodb";
import { invalidateProxyCache } from "../events/proxy";
import { possibleConverters } from "../importing/converters/index";

export const data = new SlashCommandBuilder()
    .setName("import")
    .setDescription("Imports a system from a JSON file.")
    .addStringOption(option =>
        option.setName("bot")
            .setDescription("The bot to import the system from.")
            .setChoices(
                { name: "Pluralbuddy", value: "pluralbuddy" },
                { name: "Pluralkit", value: "pluralkit" },
                {name: "Plurally", value: "plurally"},
                {name: "OpenPlural", value: "openplural"},
                {name: "PluralPort", value: "pluralport"},
                {name: "Tupperbox", value: "tupperbox"},

            )
            .setRequired(true)
    )
    .addAttachmentOption(option =>
        option.setName("file")
            .setDescription("The JSON file to import.")
            .setRequired(true)
    );

export const execute = async (interaction: ChatInputCommandInteraction) => {
    await interaction.deferReply({ ephemeral: true });

    const client = await connectToMongoDB();
    if (!client) throw new Error("Failed to connect to MongoDB");

    const bot = interaction.options.getString("bot", true);
    const file = interaction.options.getAttachment("file", true);
    const format = possibleConverters[bot];
    if (!format) throw new Error(`Unsupported import format: ${bot}`);

    const response = await fetch(file.url);
    if (!response.ok) {
        throw new Error(`Could not download the attached file (HTTP ${response.status}).`);
    }

    const parsedData = await format.parserZod.parseAsync(await response.json());
    const converter = new format.converter();
    const importedData = converter.toImport(parsedData);

    const db = client.db("plurally");
    const systems = db.collection("systems");
    const members = db.collection("members");
    const existingSystem = await systems.findOne<{ systemID: string }>({
        userId: interaction.user.id
    });

    let systemID = existingSystem?.systemID;
    if (!systemID) {
        if (!importedData.system) {
            await interaction.editReply(
                "This file has no system data, so I cannot create a system for it. Create a system first or import a file that includes one."
            );
            return;
        }

        systemID = `${interaction.user.id}-${randomUUID()}`;
        await systems.insertOne({
            userId: interaction.user.id,
            systemID,
            system: {
                name: importedData.system.systemName,
                description: importedData.system.systemDescription,
                icon: importedData.system.systemAvatar,
                createdAt: new Date()
            }
        });
    }

    const memberOperations = importedData.alters.map((alter: {
        alterId: string;
        username: string;
        displayName?: string;
        avatarUrl?: string;
        pronouns?: string;
        bio?: string;
        proxyTags: { prefix?: string; suffix?: string }[];
    }) => ({
        updateOne: {
            filter: {
                systemID,
                importSource: bot,
                importedAlterId: alter.alterId
            },
            update: {
                $set: {
                    systemID,
                    username: alter.username,
                    displayname: alter.displayName,
                    avatarUrl: alter.avatarUrl,
                    pronouns: alter.pronouns,
                    proxytag1: alter.proxyTags[0]?.prefix,
                    proxytag2: alter.proxyTags[0]?.suffix,
                    importSource: bot,
                    importedAlterId: alter.alterId,
                    autoproxy: false
                }
            },
            upsert: true
        }
    }));

    if (memberOperations.length > 0) {
        await members.bulkWrite(memberOperations);
        invalidateProxyCache(interaction.user.id);
    }

    await interaction.editReply(
        `Import complete. Imported ${importedData.alters.length} members.`
    );
};
