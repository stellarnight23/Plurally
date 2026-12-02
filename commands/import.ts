import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { connectToMongoDB } from '../events/mongodb';

export const data = new SlashCommandBuilder()
    .setName('import')
    .setDescription('Imports a system from a JSON file.')
    .addStringOption(option =>
        option.setName('bot')
            .setDescription('The bot to import the system from.')
            .setChoices(
                { name: 'Pluralbuddy', value: 'pluralbuddy' },
                { name: 'Pluralkit', value: 'pluralkit' }
            )
            .setRequired(true)
    )
    .addAttachmentOption(option =>
        option.setName('file')
            .setDescription('The JSON file to import.')
            .setRequired(true)
    );