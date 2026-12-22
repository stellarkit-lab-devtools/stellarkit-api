const fs = require("fs");
const path = require("path");

describe("Dockerfile runtime user", () => {
  it("declares a non-root USER in the final build stage", () => {
    const dockerfile = fs.readFileSync(path.join(__dirname, "..", "Dockerfile"), "utf8");
    const finalStage = dockerfile.split(/^\s*FROM\b.*$/gim).pop();
    const userInstructions = [...finalStage.matchAll(/^\s*USER\s+([^\s#]+)/gim)];

    expect(userInstructions.length).toBeGreaterThan(0);
    const finalUser = userInstructions[userInstructions.length - 1][1].split(":")[0];
    expect(finalUser.toLowerCase()).not.toBe("root");
    expect(finalUser).not.toBe("0");
  });
});
