import {SlashCommandBuilder, type ChatInputCommandInteraction} from "discord.js";
import {connectToMongoDB} from "../events/mongodb";

export const data = new SlashCommandBuilder()
    .setName("editmember")
    .setDescription("Edit the member settings.")
    .addStringOption(option =>
        option.setName('member')
            .setAutocomplete(true)
            .setDescription('The member to edit.')
            .setRequired(true)
    )
    .addStringOption(option =>
        option.setName('username')
            .setDescription('The username of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('displayname')
            .setDescription('The display name of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('id')
            .setDescription('The ID of the member to create. (optional, will be generated if not provided)')
            .setRequired(false)
    )
    .addAttachmentOption(option =>
        option.setName('pfp')
            .setDescription('The profile picture of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('pronouns')
            .setDescription('The pronouns of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('proxytag1')
            .setDescription('The proxy tag of the member to create. (prefix, e.g {prefix}text')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('proxytag2')
            .setDescription('The proxy tag of the member to create. (suffix, e.g text{suffix})')
            .setRequired(false)
    );

    export const execute = async (interaction: ChatInputCommandInteraction) => {
        await interaction.deferReply({ ephemeral: true });
        const mongoClient = await connectToMongoDB();
        if (!mongoClient) throw new Error("Failed to connect to MongoDB");

        const db = mongoClient.db("plurally");
        const memberscollection = db.collection("members");
        const member = await memberscollection.findOne({ userId: interaction.user.id });
        if (!member) {
            await interaction.editReply({ content: `No member found with this user.` });
            return;
        }
        const username = interaction.options.getString("username", true);
        const displayname = interaction.options.getString("displayname", true);
        const id = interaction.options.getString("id", true);
        const pfp = interaction.options.getAttachment("pfp");
        const pronouns = interaction.options.getString("pronouns", true);
        const proxytag1 = interaction.options.getString("proxytag1", true);
        const proxytag2 = interaction.options.getString("proxytag2", true);
        await db.collection("members").updateOne(
            { userId: interaction.user.id },
            { $set: { "member.username": username, "member.displayname": displayname, "member.id": id, "member.pfp": pfp, "member.pronouns": pronouns, "member.proxytag1": proxytag1, "member.proxytag2": proxytag2 } }
        );
        await interaction.editReply({ content: `Member settings updated!` });
    }