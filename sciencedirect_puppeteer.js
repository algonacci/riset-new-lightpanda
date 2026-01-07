"use strict";

import puppeteer from "puppeteer";
import { tavily } from '@tavily/core';

// --- TAVILY CONFIG ---
const TAVILY_API_KEY = "tvly-";
const tvly = tavily({ apiKey: TAVILY_API_KEY });
// ---------------------

async function runScienceDirectWorkflow() {
    console.log("Launching Headless Chrome (Standard Puppeteer) for Token Capture...");

    // Launch args optimization for server environment
    const browser = await puppeteer.launch({
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--window-size=1920,1080',
            '--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        ]
    });

    const page = await browser.newPage();

    let token = null;

    // Monitor network requests for the API token
    page.on('request', request => {
        const url = request.url();
        if (url.includes("sciencedirect.com/search/api?")) {
            const t = new URL(url).searchParams.get("t");
            if (t && !token) token = t;
        }
    });

    try {
        console.log("Navigating to ScienceDirect to establish session...");
        await page.goto("https://www.sciencedirect.com/search?qs=text-to-sql", {
            waitUntil: "networkidle2",
            timeout: 60000
        });

        // Small wait to ensure token is captured
        if (!token) await new Promise(r => setTimeout(r, 5000));

        if (token) {
            console.log("\nToken Intercepted Successfully!");
            console.log("Acquiring metadata using internal API...");

            // Execute the API call INSIDE the browser to use session cookies
            const results = await page.evaluate(async (t) => {
                const apiUrl = `https://www.sciencedirect.com/search/api?qs=text-to-sql&t=${t}&hostname=www.sciencedirect.com`;
                try {
                    const resp = await fetch(apiUrl, {
                        headers: { "X-Requested-With": "XMLHttpRequest" }
                    });
                    if (resp.ok) return await resp.json();
                    return { error: `HTTP ${resp.status}` };
                } catch (e) {
                    return { error: e.message };
                }
            }, token);

            if (results && !results.error) {
                console.log(`\n--- SCIENCE DIRECT LIVE RESULTS ---`);
                console.log(`Total Found: ${results.resultsFound}`);
                console.log(`Extracted Metadata: ${results.searchResults.length} records`);
                console.log("Now fetching Abstracts using Tavily (bypassing blocking)...\n");

                const fullResults = [];
                // Limit to 3 for demo, increase as needed (but watch Tavily credit usage)
                const limit = 3;

                for (let i = 0; i < Math.min(results.searchResults.length, limit); i++) {
                    const record = results.searchResults[i];
                    const title = record.title.replace(/<[^>]*>/g, "");
                    const link = `https://www.sciencedirect.com${record.link}`;

                    process.stdout.write(`[${i + 1}/${limit}] Extracting Abstract for: ${title.substring(0, 30)}... `);

                    let abstract = "Abstract could not be loaded";

                    // USE TAVILY HERE INSTEAD OF PUPPETEER NAVIGATION
                    try {
                        // Tavily expects an array of URLs for the 1st argument, and options as 2nd
                        const extraction = await tvly.extract([link], { include_images: false });

                        // DEBUG LOG
                        // console.log("Ext:", JSON.stringify(extraction).substring(0,100));

                        if (extraction && extraction.results && extraction.results.length > 0) {
                            const result = extraction.results[0];
                            // Handle potential camelCase vs snake_case inconsistency in Tavily Response
                            // Based on recent logs, it seems to be 'rawContent'
                            const raw = result.rawContent || result.raw_content;

                            if (raw && typeof raw === 'string' && raw.length > 50) {
                                // 1. Pre-Clean Content to remove ScienceDirect specific noise & TOC
                                let cleanContent = raw
                                    .replace(/Article preview[\s\S]*?References \(\d+\)/i, "") // Remove TOC block
                                    .replace(/^[\s\S]*?Under a Creative Commons license/i, "") // Remove header noise
                                    .replace(/^[\s\S]*?rights and content/i, ""); // Remove header noise

                                // 2. Try Regex for refined Abstract extraction
                                // Matches "Abstract" or "Summary" header, excluding [Abstract] links, capturing text until next section
                                const match = cleanContent.match(/(?:^|\n)(?:##\s*)?(?:Abstract|Summary)(?![^\n]*\])(?:\s*|:)\n+([\s\S]*?)(?=\n\s*(?:##\s*)?(?:Introduction|Background|Section snippets|References|Graphical abstract|Keywords|1\.|2\.))/i);

                                if (match && match[1] && match[1].trim().length > 20) {
                                    abstract = match[1].trim();
                                } else {
                                    // 3. Fallback: Cleaning for snippet generation
                                    let cleanRaw = cleanContent
                                        .replace(/^[\s\S]*?Skip to article[\s\S]*?Purchase PDF/i, "") // Remove aggressive top nav
                                        .replace(/\[Abstract\]\(#.*?\)\s*/gi, "") // Remove TOC links remaining
                                        .trim();

                                    // Take the first substantial chunk of remaining text
                                    if (cleanRaw.length > 50) {
                                        // Often the abstract is just the first text after cleaning
                                        abstract = "Snippet: " + cleanRaw.substring(0, 1000).replace(/\n+/g, " ").trim() + "...";
                                    } else {
                                        abstract = "Snippet (Raw): " + raw.substring(0, 300).replace(/\n+/g, " ") + "...";
                                    }
                                }
                            } else {
                                abstract = `Tavily returned valid result but empty/short rawContent.`;
                            }
                        } else {
                            abstract = `Tavily returned no results. Extraction dump: ${JSON.stringify(extraction)}`;
                        }
                    } catch (err) {
                        abstract = `(Tavily Error: ${err.message})`;
                    }

                    console.log("Done.");

                    fullResults.push({
                        title,
                        authors: record.authors ? record.authors.map(a => a.name).join("; ") : "N/A",
                        link,
                        doi: record.doi || "N/A",
                        abstract
                    });

                    // Rate limit for Tavily
                    await new Promise(r => setTimeout(r, 1000));
                }

                console.log("\n" + "=".repeat(80));
                console.log("FINAL RESULTS (ScienceDirect + Tavily)");
                console.log("=".repeat(80) + "\n");

                fullResults.forEach((item, i) => {
                    console.log(`[${i + 1}] ${item.title.toUpperCase()}`);
                    console.log(`    Authors: ${item.authors}`);
                    console.log(`    DOI: ${item.doi}`);
                    console.log(`    Abstract: ${item.abstract}`);
                    console.log(`    Link: ${item.link}`);
                    console.log("-".repeat(80));
                });

            } else {
                console.error("\nAPI Call Failed:", results ? results.error : "Unknown error");
            }
        } else {
            console.error("\nCould not capture token. ScienceDirect may be blocking headless access.");
        }

    } catch (e) {
        console.error("\nPuppeteer encountered an error:", e.message);
    } finally {
        await browser.close();
        process.exit();
    }
}

runScienceDirectWorkflow();
