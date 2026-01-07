"use strict";

console.time("Execution Time IEEE JSON");

async function fetchIEEE() {
    const url = "https://ieeexplore.ieee.org/rest/search";
    const payload = {
        "newsearch": true,
        "queryText": "hr cv screening",
        "highlight": true,
        "returnFacets": ["ALL"],
        "returnType": "SEARCH",
        "matchPubs": true
    };

    try {
        console.log("Fetching data from IEEE REST API...");

        const response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json, text/plain, */*",
                "Origin": "https://ieeexplore.ieee.org",
                "Referer": "https://ieeexplore.ieee.org/search/searchresult.jsp?newsearch=true&queryText=hr%20cv%20screening",
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                "Sec-Ch-Ua": '"Not/A)Brand";v="8", "Chromium";v="126", "Google Chrome";v="126"',
                "Sec-Ch-Ua-Mobile": "?0",
                "Sec-Ch-Ua-Platform": '"macOS"'
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            console.error(`HTTP error! Status: ${response.status}`);
            const text = await response.text();
            console.log("Response text:", text.substring(0, 500));
            return;
        }

        const data = await response.json();

        if (!data.records || data.records.length === 0) {
            console.log("No records found in response.");
            return;
        }

        console.log(`Successfully retrieved ${data.totalRecords} total records (showing ${data.records.length}).\n`);

        // Extract Facets Summary
        if (data.facets && data.facets.length > 0) {
            console.log("--- Search Summary (Facets) ---");
            data.facets.forEach(facet => {
                const activeChildren = facet.children.filter(c => c.active === "true" || c.numRecords > 0).slice(0, 3);
                const summaries = activeChildren.map(c => `${c.name} (${c.numRecords})`).join(", ");
                console.log(`${facet.name}: ${summaries}${facet.children.length > 3 ? "..." : ""}`);
            });
            console.log("-------------------------------\n");
        }

        const extractedData = [];

        console.log(`Processing ${data.records.length} records to get full abstracts...\n`);

        for (let i = 0; i < data.records.length; i++) {
            const record = data.records[i];
            const authors = record.authors ? record.authors.map(a => a.preferredName).join("; ") : "No authors";
            const docLink = `https://ieeexplore.ieee.org${record.documentLink}`;

            process.stdout.write(`[${i + 1}/${data.records.length}] Fetching full abstract for: ${record.articleTitle.substring(0, 50)}... `);

            let fullAbstract = record.abstract ? record.abstract.replace(/\[::|::\]/g, "") : "No abstract available";
            try {
                const docResponse = await fetch(docLink, {
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                    }
                });
                if (docResponse.ok) {
                    const html = await docResponse.text();

                    // Try to find the metadata object which contains the full abstract
                    const metaMatch = html.match(/xplGlobal\.document\.metadata=(\{.*?\});/);
                    if (metaMatch && metaMatch[1]) {
                        try {
                            const meta = JSON.parse(metaMatch[1]);
                            if (meta.abstract && meta.abstract !== "true") {
                                fullAbstract = meta.abstract;
                            }
                        } catch (e) {
                            // Fallback to a better regex if JSON parsing fails
                            const abstractMatch = html.match(/"abstract":"((?!true").*?)(?<!\\)"/);
                            if (abstractMatch && abstractMatch[1]) {
                                fullAbstract = abstractMatch[1]
                                    .replace(/\\u([0-9a-fA-F]{4})/g, (match, grp) => String.fromCharCode(parseInt(grp, 16)))
                                    .replace(/\\"/g, '"');
                            }
                        }
                        console.log("Done.");
                    } else {
                        // Very basic fallback
                        const abstractMatch = html.match(/"abstract":"((?!true").*?)"/);
                        if (abstractMatch) {
                            fullAbstract = abstractMatch[1];
                            console.log("Done (regex).");
                        } else {
                            console.log("Partial (meta not found).");
                        }
                    }
                } else {
                    console.log(`Failed (${docResponse.status}).`);
                }
                // Small delay to be polite
                await new Promise(r => setTimeout(r, 800));
            } catch (err) {
                console.log(`Error: ${err.message}`);
            }

            extractedData.push({
                index: i + 1,
                title: record.articleTitle,
                authors: authors,
                publication: record.publicationTitle,
                date: record.publicationDate,
                year: record.publicationYear,
                type: record.displayContentType || record.contentType,
                citations: record.citationCount || 0,
                downloads: record.downloadCount || 0,
                doi: record.doi || "N/A",
                abstract: fullAbstract,
                pdfLink: record.pdfLink ? `https://ieeexplore.ieee.org${record.pdfLink}` : "N/A",
                docLink: docLink
            });
        }

        console.log("\n--- COMPLETE RESULTS WITH FULL ABSTRACTS ---\n");

        extractedData.forEach(item => {
            console.log(`[${item.index}] ${item.title.toUpperCase()}`);
            console.log(`    Type: ${item.type} | Date: ${item.date} | Citations: ${item.citations} | Downloads: ${item.downloads}`);
            console.log(`    Authors: ${item.authors}`);
            console.log(`    Publication: ${item.publication}`);
            console.log(`    Abstract: ${item.abstract}`);
            console.log(`    DOI: ${item.doi}`);
            console.log(`    Links: [Full Text] ${item.docLink} | [PDF] ${item.pdfLink}`);
            console.log("-".repeat(100));
        });

    } catch (error) {
        console.error("Error during fetch:", error);
    } finally {
        console.timeEnd("Execution Time IEEE JSON");
    }
}

fetchIEEE();
