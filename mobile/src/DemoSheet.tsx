import { useEffect, useState } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { getExercise } from "@/lib/exercises";
import { demoFrames } from "./demos";
import type { Theme } from "./WorkoutScreen";

/** Full-screen "how to" for one exercise: the start/end photos saved on the phone, looped, plus cues. */
export function DemoSheet({ c, exerciseId, onClose }: { c: Theme; exerciseId: string; onClose: () => void }) {
  const ex = getExercise(exerciseId);
  if (!ex) return null;

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" visible onRequestClose={onClose}>
      <View style={[s.fill, { backgroundColor: c.bg }]}>
        <View style={[s.head, { borderColor: c.line }]}>
          <Text style={{ color: c.text, fontSize: 20, fontWeight: "800", flex: 1 }} numberOfLines={2}>
            {ex.name}
          </Text>
          <Pressable onPress={onClose} hitSlop={10} style={[s.done, { backgroundColor: c.accent }]}>
            <Text style={{ color: c.accentInk, fontSize: 17, fontWeight: "700" }}>Done</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}>
          <Photos c={c} id={exerciseId} name={ex.name} />
          <View style={{ gap: 8 }}>
            {ex.cues.map((cue) => (
              <Text key={cue} style={{ color: c.text, fontSize: 17, lineHeight: 24 }}>
                • {cue}
              </Text>
            ))}
          </View>
          {ex.mistakes.length > 0 && <Text style={{ color: c.muted, fontSize: 15 }}>Avoid: {ex.mistakes.join("; ").toLowerCase()}</Text>}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** The start/end photos, swapped every second so the movement reads like a short animation. */
function Photos({ c, id, name }: { c: Theme; id: string; name: string }) {
  const frames = demoFrames(id);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (frames.length < 2) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % frames.length), 1100);
    return () => clearInterval(t);
  }, [frames.length]);
  if (frames.length === 0)
    return <Text style={{ color: c.muted, fontSize: 15 }}>No demo for this one yet. It downloads next time you open a workout with signal.</Text>;
  return (
    <View style={s.demo}>
      {frames.map((src, i) => (
        <Image key={i} source={src} resizeMode="contain" style={[StyleSheet.absoluteFill, { opacity: frame === i ? 1 : 0 }]} accessibilityLabel={`${name}, ${i === 0 ? "start" : "end"} position`} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  done: { borderRadius: 12, paddingHorizontal: 18, height: 44, justifyContent: "center" },
  demo: { width: "100%", aspectRatio: 4 / 3, borderRadius: 16, overflow: "hidden", backgroundColor: "#ffffff" },
});
