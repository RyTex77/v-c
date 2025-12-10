import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { MessageBubble } from "./MessageBubble";
import { ChatInput } from "./ChatInput";
import { CodeDisplay } from "./CodeDisplay";
import { generateSenderId } from "@/lib/generateCode";
import { toast } from "sonner";
import { ArrowLeft, Users } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Message {
  id: string;
  content: string | null;
  media_url: string | null;
  sender_id: string;
  created_at: string;
  is_deleted: boolean;
}

interface ChatRoomProps {
  roomId: string;
  roomCode: string;
  onLeave: () => void;
}

export function ChatRoom({ roomId, roomCode, onLeave }: ChatRoomProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const senderId = generateSenderId();

  useEffect(() => {
    // Fetch existing messages
    const fetchMessages = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("room_id", roomId)
        .order("created_at", { ascending: true });

      if (error) {
        console.error("Error fetching messages:", error);
        return;
      }

      setMessages(data || []);
    };

    fetchMessages();

    // Subscribe to realtime updates
    const channel = supabase
      .channel(`room-${roomId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
          filter: `room_id=eq.${roomId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            setMessages((prev) => [...prev, payload.new as Message]);
          } else if (payload.eventType === "UPDATE") {
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === payload.new.id ? (payload.new as Message) : msg
              )
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (content: string, mediaFile?: File) => {
    setIsLoading(true);
    try {
      let mediaUrl = null;

      if (mediaFile) {
        const fileName = `${roomId}/${Date.now()}-${mediaFile.name}`;
        const { data: uploadData, error: uploadError } = await supabase.storage
          .from("chat-media")
          .upload(fileName, mediaFile);

        if (uploadError) {
          console.error("Upload error:", uploadError);
          toast.error("Failed to upload media");
        } else {
          const { data: urlData } = supabase.storage
            .from("chat-media")
            .getPublicUrl(fileName);
          mediaUrl = urlData.publicUrl;
        }
      }

      const { error } = await supabase.from("messages").insert({
        room_id: roomId,
        sender_id: senderId,
        content: content || null,
        media_url: mediaUrl,
      });

      if (error) throw error;
    } catch (error) {
      console.error("Error sending message:", error);
      toast.error("Failed to send message");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async (messageId: string) => {
    try {
      const { error } = await supabase
        .from("messages")
        .update({ is_deleted: true })
        .eq("id", messageId);

      if (error) throw error;
      toast.success("Message deleted");
    } catch (error) {
      console.error("Error deleting message:", error);
      toast.error("Failed to delete message");
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="glass-card rounded-none border-x-0 border-t-0 px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={onLeave}
              className="text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="font-semibold text-foreground">SecureChat</h1>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <div className="pulse-dot" />
                <span>Connected</span>
              </div>
            </div>
          </div>
          <div className="hidden sm:block">
            <CodeDisplay code={roomCode} />
          </div>
        </div>
      </header>

      {/* Messages */}
      <main className="flex-1 overflow-y-auto p-4">
        <div className="max-w-3xl mx-auto space-y-4">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center animate-fade-in">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                <Users className="w-8 h-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-medium text-foreground mb-2">
                No messages yet
              </h3>
              <p className="text-muted-foreground text-sm max-w-xs">
                Share your code with someone to start chatting. Messages will
                appear here.
              </p>
            </div>
          ) : (
            messages.map((message) => (
              <MessageBubble
                key={message.id}
                content={message.content || ""}
                mediaUrl={message.media_url}
                isOwn={message.sender_id === senderId}
                timestamp={message.created_at}
                isDeleted={message.is_deleted}
                onDelete={
                  message.sender_id === senderId
                    ? () => handleDelete(message.id)
                    : undefined
                }
              />
            ))
          )}
          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* Input */}
      <footer className="glass-card rounded-none border-x-0 border-b-0 p-4">
        <div className="max-w-3xl mx-auto">
          <ChatInput onSend={handleSend} isLoading={isLoading} />
        </div>
      </footer>
    </div>
  );
}
