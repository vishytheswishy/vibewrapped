/** bun scripts/shots.ts [http://localhost:3111/demo] [shots/astra] [calm] */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const [url = "http://localhost:3111/demo", folder = "shots/astra", mode] = process.argv.slice(2);
const calm = mode === "calm";
const browser = await chromium.launch();
try {
  await Promise.all(
    [
      ["phone", 390, 844],
      ["desk", 1440, 900],
    ].map(async (sizes) => {
      const [device, width, height] = sizes as [string, number, number];
      const dir = `${folder}/${device}`;
      mkdirSync(dir, { recursive: true });
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: calm ? "reduce" : "no-preference",
        isMobile: device === "phone",
        hasTouch: device === "phone",
      });
      page.on("pageerror", (e) => console.error(e.message));
      await page.goto(url);
      await page.addStyleTag({ content: "nextjs-portal{display:none}" });
      await page.locator(".card").waitFor();
      await page.evaluate(() => document.fonts.ready);
      const images: string[] = [];
      for (;;) {
        const card = page.locator(".card");
        const scene = await card.getAttribute("id");
        await page.waitForTimeout(calm ? 260 : scene === "legends" ? 5700 : 3450);
        console.log(device, scene);
        const png = await page.screenshot({ path: `${dir}/${scene}.png` });
        images.push(png.toString("base64"));
        if (await page.getByRole("button", { name: "Replay" }).count()) break;
        await page.keyboard.press("ArrowRight");
        await page.locator(`#${scene}`).waitFor({ state: "detached", timeout: 2500 });
      }
      await page.getByRole("button", { name: "Replay" }).click();
      const sheet = await page.evaluate(
        async ({ images, width, height }) => {
          const columns = width < height ? 5 : 3;
          const canvas = document.createElement("canvas");
          canvas.width = (width + 8) * columns;
          canvas.height = (height + 8) * Math.ceil(images.length / columns);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Cannot compose contact sheet");
          context.fillStyle = "#24212a";
          context.fillRect(0, 0, canvas.width, canvas.height);
          for (const [index, frame] of images.entries()) {
            const img = new Image();
            img.src = `data:image/png;base64,${frame}`;
            await img.decode();
            context.drawImage(
              img,
              (index % columns) * (width + 8),
              Math.floor(index / columns) * (height + 8),
            );
          }
          return canvas.toDataURL().split(",")[1];
        },
        { images, width, height },
      );
      if (sheet) await Bun.write(`${folder}/${device}-sheet.png`, Buffer.from(sheet, "base64"));
      await page.close();
    }),
  );
} finally {
  await browser.close();
}
