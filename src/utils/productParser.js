const SUPPORTED_PRODUCTS = []; // Kept for compatibility if used elsewhere

function parseGroceryItems(text) {
    if (!text) return [];
    
    // Split by comma or newline
    const rawItems = text.split(/,|\n/);
    const items = [];
    
    for (let item of rawItems) {
        // Remove surrounding quotes, trim whitespace
        let clean = item.replace(/^['"]|['"]$/g, '').trim(); 
        if (clean.length > 0) {
            // Filter out common conversational words that aren't orders
            if (['hi', 'hello', 'hey', 'checkout', 'cart', 'history', 'same'].includes(clean.toLowerCase())) continue;
            
            items.push({
                name: clean,
                quantity: "1", 
                unit: ""
            });
        }
    }
    
    return items;
}

module.exports = { parseGroceryItems, SUPPORTED_PRODUCTS };
