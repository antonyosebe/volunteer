import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  ApiError,
  listMessageInbox,
  listMessageThread,
  mediaUrl,
  searchCommunity,
  sendMessage,
  type MessageFile,
  type CommunityPerson,
  type DirectMessage,
  type MessageInboxItem,
} from "../api";
import { formatWhen, initials } from "../format";
import { useSession } from "../session";
import { colors } from "../theme";

type Other = { id: string; name: string; photoPath?: string | null };

export function Messages({ initial }: { initial?: Other | null }) {
  const { session } = useSession();
  const clientId = session?.clientId;
  const [other, setOther] = useState<Other | null>(initial ?? null);
  const [inbox, setInbox] = useState<MessageInboxItem[]>([]);
  const [thread, setThread] = useState<DirectMessage[]>([]);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<CommunityPerson[]>([]);
  const [searchReady, setSearchReady] = useState(true);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<MessageFile | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const loadInbox = useCallback(async () => {
    if (!clientId) return;
    const rows = await listMessageInbox(clientId);
    setInbox(Array.isArray(rows) ? rows : []);
  }, [clientId]);

  useEffect(() => {
    if (!clientId) {
      setStatus("ready");
      return;
    }
    let active = true;
    setStatus("loading");
    loadInbox()
      .then(() => {
        if (active) {
          setError(null);
          setStatus("ready");
        }
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(caught instanceof ApiError ? caught.message : "Could not read your messages.");
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [clientId, loadInbox]);

  useEffect(() => {
    if (!clientId || !other) {
      setThread([]);
      return;
    }
    const viewerId = clientId;
    const otherId = other.id;
    let ignore = false;
    async function load() {
      try {
        const rows = await listMessageThread(viewerId, otherId);
        if (!ignore) setThread(Array.isArray(rows) ? rows : []);
      } catch (caught: unknown) {
        if (!ignore) setError(caught instanceof ApiError ? caught.message : "Could not read this conversation.");
      }
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [clientId, other]);

  useEffect(() => {
    const needle = query.trim();
    if (!clientId || !needle) {
      setPeople([]);
      setSearchReady(true);
      return;
    }
    setSearchReady(false);
    let ignore = false;
    const timer = setTimeout(() => {
      searchCommunity(clientId, needle)
        .then((rows) => {
          if (ignore) return;
          const found = Array.isArray(rows) ? rows : [];
          setPeople(found.filter((person) => person.kind !== "organisation" && person.id !== clientId));
          setSearchReady(true);
        })
        .catch(() => {
          if (ignore) return;
          setPeople([]);
          setSearchReady(true);
        });
    }, 200);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [clientId, query]);

  async function attach() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError("Allow photo access to add an attachment.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.6,
      base64: true,
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    if (!asset.base64) {
      setError("Could not read that photo. Choose another one.");
      return;
    }
    if (asset.fileSize && asset.fileSize > 12 * 1024 * 1024) {
      setError("That image is larger than 12 MB.");
      return;
    }
    const type = asset.mimeType || "image/jpeg";
    const extension = type.includes("png") ? "png" : type.includes("webp") ? "webp" : type.includes("gif") ? "gif" : "jpg";
    setError(null);
    setAttachment({ uri: asset.uri, name: `photo.${extension}`, type, base64: asset.base64 });
  }

  async function send() {
    if (!clientId || !other) return;
    const body = draft.trim();
    if (!body && !attachment) return;
    setSending(true);
    setError(null);
    try {
      await sendMessage(clientId, other.id, body, attachment ?? undefined);
      setDraft("");
      setAttachment(null);
      const rows = await listMessageThread(clientId, other.id);
      setThread(Array.isArray(rows) ? rows : []);
      await loadInbox();
    } catch (caught: unknown) {
      setError(caught instanceof ApiError ? caught.message : "Could not send this message.");
    } finally {
      setSending(false);
    }
  }

  return (
    <View style={styles.screen}>
      {!clientId ? (
        <View style={styles.center}>
          <Text style={styles.message}>Messages are available once you are signed in.</Text>
        </View>
      ) : status === "loading" && !other ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.teal} />
        </View>
      ) : status === "error" && !other ? (
        <View style={styles.center}>
          <Text style={styles.message}>{error}</Text>
        </View>
      ) : other ? (
        <View style={styles.thread}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to messages" onPress={() => setOther(null)} style={styles.threadBack}>
            <View style={styles.backMark} />
            <PersonFace name={other.name} photoPath={other.photoPath ?? null} size={32} />
            <Text style={styles.threadName} numberOfLines={1}>{other.name}</Text>
          </Pressable>
          <FlatList
            data={thread}
            keyExtractor={(item) => item.messageId}
            contentContainerStyle={styles.threadList}
            ListEmptyComponent={<Text style={styles.message}>No messages yet. Say hello.</Text>}
            renderItem={({ item }) => {
              const image = mediaUrl(item.imagePath);
              return (
                <View style={[styles.bubble, item.mine ? styles.mine : styles.theirs]}>
                  {image ? <Image source={{ uri: image }} style={styles.attachment} /> : null}
                  {item.body ? <Text style={[styles.bubbleText, item.mine && styles.mineText]}>{item.body}</Text> : null}
                  <Text style={[styles.when, item.mine && styles.mineWhen]}>{formatWhen(item.createdAt)}</Text>
                </View>
              );
            }}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {attachment ? (
            <View style={styles.previewRow}>
              <Image source={{ uri: attachment.uri }} style={styles.preview} />
              <Pressable accessibilityRole="button" accessibilityLabel="Remove attachment" onPress={() => setAttachment(null)}>
                <Text style={styles.remove}>Remove</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.composer}>
            <Pressable accessibilityRole="button" accessibilityLabel="Add attachment" onPress={() => void attach()} style={styles.plus}>
              <View style={styles.plusBar} />
              <View style={[styles.plusBar, styles.plusBarVertical]} />
            </Pressable>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Message"
              placeholderTextColor="#8e8e93"
              style={styles.input}
              maxLength={1000}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={sending || (draft.trim().length === 0 && !attachment)}
              onPress={() => void send()}
              style={[styles.send, (sending || (draft.trim().length === 0 && !attachment)) && styles.sendIdle]}
            >
              <View style={styles.arrow}>
                <View style={styles.arrowHead} />
                <View style={styles.arrowStem} />
              </View>
            </Pressable>
          </View>
        </View>
      ) : (
        <FlatList
          data={query.trim() ? [] : inbox}
          keyExtractor={(item) => item.otherId}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.find}>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Find a volunteer or organisation"
                placeholderTextColor="#9aa0a6"
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.findInput}
              />
              {people.map((person) => (
                <Pressable key={`${person.kind}-${person.id}`} onPress={() => { setOther({ id: person.id, name: person.name, photoPath: person.photoPath }); setQuery(""); }} style={styles.person}>
                  <PersonFace name={person.name} photoPath={person.photoPath} />
                  <View style={styles.personCopy}>
                    <Text style={styles.name}>{person.name}</Text>
                    <Text style={styles.meta}>{person.kind === "volunteer" ? "Volunteer" : "Organisation"}</Text>
                  </View>
                </Pressable>
              ))}
              {query.trim().length > 0 && searchReady && people.length === 0 ? (
                <Text style={styles.message}>No one matches that search.</Text>
              ) : null}
              {inbox.length === 0 && query.trim().length === 0 ? (
                <Text style={styles.message}>No messages yet. Find someone above to start a conversation.</Text>
              ) : null}
            </View>
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => setOther({ id: item.otherId, name: item.fullName, photoPath: item.photoPath })} style={styles.row}>
              <PersonFace name={item.fullName} photoPath={item.photoPath} />
              <View style={styles.personCopy}>
                <Text style={styles.name}>{item.fullName}</Text>
                <Text style={styles.meta} numberOfLines={1}>{item.body}</Text>
              </View>
              {item.unread > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.unread}</Text>
                </View>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

function PersonFace({ name, photoPath, size = 40 }: { name: string; photoPath: string | null; size?: number }) {
  const photo = mediaUrl(photoPath);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [photo]);
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (photo && !failed) {
    return <Image source={{ uri: photo }} onError={() => setFailed(true)} style={[styles.avatar, box]} />;
  }
  return (
    <View style={[styles.avatarFallback, box]}>
      <Text style={[styles.avatarText, size < 40 && styles.avatarTextSmall]}>{initials(name)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },
  threadBack: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  backMark: {
    width: 10,
    height: 10,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderColor: colors.teal,
    transform: [{ rotate: "45deg" }, { translateX: 1 }],
  },
  threadName: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: "700" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  list: { paddingBottom: 24 },
  find: { paddingHorizontal: 16, paddingTop: 16, gap: 8 },
  findInput: {
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: colors.field,
    paddingHorizontal: 14,
    color: colors.ink,
    fontSize: 15,
  },
  person: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    padding: 12,
  },
  personCopy: { flex: 1 },
  name: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  meta: { color: colors.muted, fontSize: 13 },
  message: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 16 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.field },
  avatarFallback: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(18,134,200,0.12)",
  },
  avatarText: { color: colors.teal, fontSize: 13, fontWeight: "700" },
  avatarTextSmall: { fontSize: 11 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: colors.teal, paddingHorizontal: 6 },
  badgeText: { color: colors.white, fontSize: 12, fontWeight: "700" },
  thread: { flex: 1 },
  threadList: { padding: 16, gap: 8 },
  bubble: { maxWidth: "80%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.teal },
  theirs: { alignSelf: "flex-start", backgroundColor: "rgba(18,134,200,0.12)" },
  bubbleText: { color: colors.ink, fontSize: 14, lineHeight: 20 },
  mineText: { color: colors.white },
  when: { marginTop: 4, color: colors.muted, fontSize: 11 },
  mineWhen: { color: "rgba(255,255,255,0.75)" },
  error: { color: colors.danger, fontSize: 13, fontWeight: "600", paddingHorizontal: 16 },
  attachment: { width: 180, height: 180, borderRadius: 12, marginBottom: 6, backgroundColor: colors.field },
  previewRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingTop: 8, backgroundColor: colors.white },
  preview: { width: 56, height: 56, borderRadius: 8, backgroundColor: colors.field },
  remove: { color: colors.teal, fontSize: 13, fontWeight: "700" },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  plus: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.field,
  },
  plusBar: {
    position: "absolute",
    width: 14,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.ink,
  },
  plusBarVertical: {
    transform: [{ rotate: "90deg" }],
  },
  input: {
    flex: 1,
    minHeight: 34,
    borderRadius: 17,
    backgroundColor: colors.field,
    paddingHorizontal: 14,
    color: colors.ink,
    fontSize: 16,
  },
  send: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#0a84ff",
  },
  sendIdle: {
    opacity: 0.45,
  },
  arrow: {
    width: 14,
    height: 16,
    alignItems: "center",
  },
  arrowHead: {
    width: 8,
    height: 8,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: colors.white,
    transform: [{ rotate: "-45deg" }],
    marginTop: 1,
  },
  arrowStem: {
    width: 2,
    height: 9,
    borderRadius: 1,
    backgroundColor: colors.white,
    marginTop: -4,
  },
});
