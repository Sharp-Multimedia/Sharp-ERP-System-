import { fireEvent, render, screen } from "@testing-library/react";

import { VideoDemo } from "./VideoDemo";
import { DEMO_VIDEOS } from "./siteConfig";

describe("VideoDemo language switcher", () => {
  it("renders English, Hindi, and Marathi buttons and switches the video source cleanly", () => {
    const playStub = vi.fn().mockResolvedValue(undefined);
    const loadStub = vi.fn();
    Object.defineProperty(HTMLMediaElement.prototype, "play", { configurable: true, value: playStub });
    Object.defineProperty(HTMLMediaElement.prototype, "load", { configurable: true, value: loadStub });

    render(<VideoDemo />);

    const video = document.querySelector("video")!;
    expect(video.getAttribute("src")).toBe(DEMO_VIDEOS[0]!.src);
    expect(screen.getByText("2 min · English voice-over")).toBeInTheDocument();

    const enBtn = screen.getByRole("button", { name: "English" });
    const hiBtn = screen.getByRole("button", { name: "हिन्दी (Hindi)" });
    const mrBtn = screen.getByRole("button", { name: "मराठी (Marathi)" });

    expect(enBtn).toHaveAttribute("aria-pressed", "true");
    expect(hiBtn).toHaveAttribute("aria-pressed", "false");
    expect(mrBtn).toHaveAttribute("aria-pressed", "false");

    // Switch to Hindi
    fireEvent.click(hiBtn);
    expect(hiBtn).toHaveAttribute("aria-pressed", "true");
    expect(enBtn).toHaveAttribute("aria-pressed", "false");
    expect(video.getAttribute("src")).toBe("/video/sharp-erp-demo%20Hindi.mp4");
    expect(screen.getByText("2 min · हिंदी आवाज़ के साथ")).toBeInTheDocument();

    // Switch to Marathi
    fireEvent.click(mrBtn);
    expect(mrBtn).toHaveAttribute("aria-pressed", "true");
    expect(video.getAttribute("src")).toBe("/video/sharp-erp-demo%20Marathi.mp4");
    expect(screen.getByText("2 min · मराठी आवाजासह")).toBeInTheDocument();

    // Pressing play starts playback of selected Marathi video
    fireEvent.click(screen.getByRole("button", { name: "Play the 2-minute demo video in Marathi" }));
    expect(playStub).toHaveBeenCalled();

    // Switching back to English while started reloads media and resumes playback once metadata loads
    fireEvent.click(enBtn);
    expect(loadStub).toHaveBeenCalled();
    expect(video.getAttribute("src")).toBe("/video/sharp-erp-demo%20English.mp4");
  });
});
