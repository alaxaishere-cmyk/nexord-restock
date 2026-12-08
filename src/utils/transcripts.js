'use strict';

/**
 * HTML transcript generator (wraps discord-html-transcripts).
 * Used by the Close Ticket flow to archive channels.
 */

const { createTranscript } = require('discord-html-transcripts');

/**
 * Builds an HTML transcript attachment for a text channel.
 * @param {import('discord.js').TextChannel} channel
 * @returns {Promise<import('discord.js').AttachmentBuilder>}
 */
async function buildTranscript(channel) {
  return createTranscript(channel, {
    limit: 500,
    filename: `${channel.name || 'channel'}-transcript.html`,
    poweredBy: false,
  });
}

module.exports = { buildTranscript };
